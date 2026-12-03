import { AuthErrorCode } from '@im/shared';
import type {
  CreateUserInput,
  Paginated,
  UpdateUserInput,
  UserDetail,
  UserListQuery,
  UserSummary,
} from '@im/shared';
import type { PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { Logger } from 'pino';
import type { Clock } from '../../common/clock';
import type { Tx, TransactionRunner } from '../../common/db';
import { SERIALIZATION_FAILURE, UNIQUE_VIOLATION, isPrismaError } from '../../common/db';
import { conflict, forbidden, notFound } from '../../common/errors';
import type { PendingEvents } from '../../common/event-bus';
import type { RuleResult } from './auth.domain';
import { checkAdminReset, checkDeactivate, checkRoleChange, normalizeEmail } from './auth.domain';
import type { CommanderCheck } from './ports/commander-check';
import type { PasswordHasher } from './password';
import type { SessionService } from './session.service';
import { toUserDetail, toUserSummary, usersRepository as repo } from './users.repository';

export interface UserServiceDeps {
  prisma: PrismaClient;
  clock: Clock;
  logger: Logger;
  transactions: TransactionRunner;
  passwords: PasswordHasher;
  sessionService: SessionService;
  commanderCheck: CommanderCheck;
}

/** The logged-in user performing an action (`req.user`). */
export type Actor = Express.AuthUser;

export interface UserService {
  /** UC-6. Admin only. */
  create(actor: Actor, input: CreateUserInput): Promise<UserDetail>;
  /** UC-7. Admin only. Changes `name` and/or `appRole`. */
  update(actor: Actor, id: string, input: UpdateUserInput): Promise<UserDetail>;
  /** UC-8. Admin only. Idempotent. Ends the user's sessions and emits `user.deactivated` after commit. */
  deactivate(actor: Actor, id: string): Promise<UserDetail>;
  /** UC-8. Admin only. Idempotent. */
  reactivate(actor: Actor, id: string): Promise<UserDetail>;
  /** UC-9. Admin only. Sets a temporary password and ends all of the user's sessions. */
  resetPassword(actor: Actor, id: string, temporaryPassword: string): Promise<void>;
  /**
   * UC-10 directory. A Member sees active users as `UserSummary`. An Admin sees everyone as `UserDetail`
   * and may filter by `isActive` and `appRole` (a Member's filters are ignored).
   */
  list(actor: Actor, query: UserListQuery): Promise<Paginated<UserSummary | UserDetail>>;
  /** UC-10. A Member gets the `UserSummary` of an active user, otherwise 404. An Admin gets any user's `UserDetail`. */
  getById(actor: Actor, id: string): Promise<UserSummary | UserDetail>;

  // ---- Provided to other modules (spec section 9.1) ----

  /**
   * Makes sure a referenced user exists and is active (AU-R16). Unknown user: `404 NOT_FOUND`. Inactive user:
   * `409 USER_INACTIVE`. Callers that need a different status catch the `AppError` and map it.
   */
  getActiveUserOrThrow(id: string, opts?: { tx?: Tx }): Promise<UserDetail>;
  /**
   * Takes a write lock on an active user inside `tx` (`UPDATE ... WHERE is_active`), so a concurrent deactivation
   * conflicts under Serializable. Used by `people` before making someone Incident Commander. Unknown user:
   * `404 NOT_FOUND`. Inactive user: `409 USER_INACTIVE`.
   */
  lockActiveUser(tx: Tx, id: string): Promise<void>;
  /** Directory lookup for pickers: active users whose name or email contains `q`, as `UserSummary`. */
  searchActive(q: string, opts?: { page?: number; pageSize?: number }): Promise<Paginated<UserSummary>>;
  /**
   * Names for history views (`declaredBy`, `commander`, timeline actors): `UserSummary` by ID, **including
   * deactivated users**. Unknown IDs are absent from the map. One query; empty input makes no query. Not exposed over HTTP.
   */
  getSummariesByIds(ids: readonly string[], opts?: { tx?: Tx }): Promise<Map<string, UserSummary>>;
}

/** Throws the error behind a failed rule check (all are `409`). */
function unwrap(result: RuleResult): void {
  if (!result.ok) throw conflict(result.code, result.message, result.details);
}

function assertAdmin(actor: Actor): void {
  if (actor.appRole !== 'ADMIN') throw forbidden('Only Admins can do this');
}

export function createUserService(deps: UserServiceDeps): UserService {
  const { prisma, clock, logger, transactions, passwords, sessionService, commanderCheck } = deps;

  /** Structured admin-action log line (spec section 10). Never includes passwords. */
  const logAction = (event: string, actor: Actor, targetUserId: string) =>
    logger.info({ event, actorId: actor.id, targetUserId }, 'Admin user action');

  /**
   * Check-then-write that counts Admins: Serializable, one retry, then `409`. Two Admins can't demote or
   * deactivate each other at the same moment and leave zero (plan section 4.6).
   */
  async function serializable<T>(fn: (tx: Tx, events: PendingEvents) => Promise<T>): Promise<T> {
    try {
      return await transactions.run(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        retries: 1,
      });
    } catch (err) {
      if (isPrismaError(err, SERIALIZATION_FAILURE)) {
        throw conflict(
          AuthErrorCode.CONCURRENT_MODIFICATION,
          'The account was changed at the same time. Try again',
        );
      }
      throw err;
    }
  }

  return {
    async create(actor, input) {
      assertAdmin(actor);
      const passwordHash = await passwords.hash(input.temporaryPassword);
      try {
        const user = await repo.create(prisma, {
          email: normalizeEmail(input.email),
          name: input.name,
          passwordHash,
          appRole: input.appRole,
          mustChangePassword: true,
        });
        logAction('user.created', actor, user.id);
        return toUserDetail(user);
      } catch (err) {
        if (isPrismaError(err, UNIQUE_VIOLATION)) {
          throw conflict(AuthErrorCode.EMAIL_TAKEN, 'A user with this email already exists');
        }
        throw err;
      }
    },

    async update(actor, id, input) {
      const updated = await serializable(async (tx) => {
        const target = await repo.findById(tx, id);
        if (!target) throw notFound('User not found');
        assertAdmin(actor);

        if (input.appRole !== undefined) {
          const activeAdminCount = await repo.countActiveAdmins(tx);
          unwrap(checkRoleChange({ actorId: actor.id, target, newRole: input.appRole, activeAdminCount }));
        }
        const data: Prisma.UserUpdateInput = {};
        if (input.name !== undefined) data.name = input.name;
        if (input.appRole !== undefined) data.appRole = input.appRole;
        return repo.update(tx, id, data);
      });
      logAction('user.updated', actor, id);
      return toUserDetail(updated);
    },

    async deactivate(actor, id) {
      const { user, changed } = await serializable(async (tx, events) => {
        const target = await repo.findById(tx, id);
        if (!target) throw notFound('User not found');
        assertAdmin(actor);
        // Already inactive: nothing to do, no event.
        if (!target.isActive) return { user: target, changed: false };

        // Read inside this transaction, so a concurrent change of IC conflicts with this check.
        const commandedIncidents = await commanderCheck.listOpenIncidentsCommandedBy(id, { tx });
        const activeAdminCount = await repo.countActiveAdmins(tx);
        unwrap(checkDeactivate({ actorId: actor.id, target, activeAdminCount, commandedIncidents }));

        const updated = await repo.update(tx, id, { isActive: false, deactivatedAt: clock() });
        await sessionService.destroyAllForUser(id, tx);
        events.queue('user.deactivated', { userId: id });
        return { user: updated, changed: true };
      });
      if (changed) logAction('user.deactivated', actor, id);
      return toUserDetail(user);
    },

    async reactivate(actor, id) {
      const target = await repo.findById(prisma, id);
      if (!target) throw notFound('User not found');
      assertAdmin(actor);
      if (target.isActive) return toUserDetail(target);

      const updated = await repo.update(prisma, id, { isActive: true, deactivatedAt: null });
      logAction('user.reactivated', actor, id);
      return toUserDetail(updated);
    },

    async list(actor, query) {
      const { page, pageSize, q } = query;
      const { items, total } =
        actor.appRole === 'ADMIN'
          ? await repo.searchDetails(prisma, {
              q,
              page,
              pageSize,
              isActive: query.isActive,
              appRole: query.appRole,
            })
          : await repo.searchSummaries(prisma, { q, page, pageSize });
      return { items, total, page, pageSize };
    },

    async getById(actor, id) {
      const user = await repo.findById(prisma, id);
      if (actor.appRole === 'ADMIN') {
        if (!user) throw notFound('User not found');
        return toUserDetail(user);
      }
      // Members only know active users; an inactive one looks like a missing one.
      if (!user?.isActive) throw notFound('User not found');
      return toUserSummary(user);
    },

    async getActiveUserOrThrow(id, opts = {}) {
      const user = await repo.findById(opts.tx ?? prisma, id);
      if (!user) throw notFound('User not found');
      if (!user.isActive) throw conflict(AuthErrorCode.USER_INACTIVE, 'User is deactivated');
      return toUserDetail(user);
    },

    async lockActiveUser(tx, id) {
      const { count } = await tx.user.updateMany({
        where: { id, isActive: true },
        data: { updatedAt: clock() },
      });
      if (count === 1) return;
      const user = await repo.findById(tx, id);
      if (!user) throw notFound('User not found');
      throw conflict(AuthErrorCode.USER_INACTIVE, 'User is deactivated');
    },

    async searchActive(q, opts = {}) {
      const page = opts.page ?? 1;
      const pageSize = opts.pageSize ?? 20;
      const { items, total } = await repo.searchSummaries(prisma, {
        q: q.trim() || undefined,
        page,
        pageSize,
      });
      return { items, total, page, pageSize };
    },

    async getSummariesByIds(ids, opts = {}) {
      const unique = [...new Set(ids)];
      if (unique.length === 0) return new Map();
      const rows = await repo.findSummariesByIds(opts.tx ?? prisma, unique);
      return new Map(rows.map((u) => [u.id, toUserSummary(u)]));
    },

    async resetPassword(actor, id, temporaryPassword) {
      const target = await repo.findById(prisma, id);
      if (!target) throw notFound('User not found');
      assertAdmin(actor);
      unwrap(checkAdminReset({ actorId: actor.id, targetId: id }));

      const passwordHash = await passwords.hash(temporaryPassword);
      await transactions.run(async (tx) => {
        await repo.update(tx, id, { passwordHash, mustChangePassword: true });
        await sessionService.destroyAllForUser(id, tx);
      });
      logAction('user.password-reset', actor, id);
    },
  };
}
