import type {
  AddParticipantInput,
  ChangeParticipantRoleInput,
  HandoffCommanderInput,
  HandoffResult,
  IncidentRole,
  JoinParticipantInput,
  Paginated,
  PaginationQuery,
  ParticipantView,
  UserRef,
  UserSummary,
} from '@im/shared';
import { formatIncidentNumber, PeopleErrorCode } from '@im/shared';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { Clock } from '../../common/clock';
import type { Tx, TransactionRunner } from '../../common/db';
import { isPrismaError, UNIQUE_VIOLATION } from '../../common/db';
import type { PendingEvents } from '../../common/event-bus';
import { AppError, conflict, forbidden } from '../../common/errors';
import type { CommanderCheck } from '../auth/ports/commander-check';
import type { UserService } from '../auth/users.service';
import type { IncidentCore, IncidentService } from '../incidents';
import type { TimelineService } from '../timeline-postmortem';
import type { ParticipantState, TargetUser } from './people.domain';
import {
  authorizeHandoff,
  authorizeManage,
  authorizeRoleChange,
  checkAdd,
  checkJoin,
  checkLeave,
  checkRemove,
  checkRoleChange,
  diffRole,
  findParticipant,
  planHandoff,
} from './people.domain';
import { unwrap } from './people.errors';
import { queueParticipantEvent } from './people.events';
import { peopleRepository as repo } from './people.repository';

/**
 * Early part of `participantService` (CONTEXT.md section 10 C3, people spec section 9.3): the read functions other
 * modules need, plus `addInitialCommander`. The `people` build adds join, leave, roles, hand-off and endpoints.
 */
export interface ParticipantService extends CommanderCheck {
  /**
   * Makes `userId` the incident's only `COMMANDER`, inside the declare transaction (INC-2, UC-11). Writes no
   * timeline entry and emits no event: `INCIDENT_DECLARED` names the IC. A second call for the same incident fails on
   * the one-commander index; that is a programming error. `tx` is first.
   */
  addInitialCommander(tx: Tx, incidentId: string, userId: string): Promise<void>;
  /** The user's role on the incident, or `null`. Works for `CLOSED` incidents. Never throws for "not a participant". */
  getRole(incidentId: string, userId: string, opts?: { tx?: Tx }): Promise<IncidentRole | null>;
  /**
   * Returns the role when the user holds one of `roles`, else `403 FORBIDDEN` with
   * `details { requiredRoles, actualRole }`. No incident lookup, no status check, no Admin bypass (OQ-7, C2).
   */
  requireIncidentRole(
    incidentId: string,
    userId: string,
    roles: readonly IncidentRole[],
    opts?: { tx?: Tx },
  ): Promise<IncidentRole>;
  /** `UserSummary` of the IC, deactivated users included. A missing IC is a broken invariant (500). */
  getCommander(incidentId: string): Promise<UserSummary>;
  /** ICs of many incidents in one query. Incidents without an IC are absent. */
  getCommanders(incidentIds: readonly string[]): Promise<Map<string, UserSummary>>;
}

export interface ParticipantServiceDeps {
  prisma: PrismaClient;
  userService: Pick<UserService, 'lockActiveUser'>;
}

export function createParticipantService(deps: ParticipantServiceDeps): ParticipantService {
  const { prisma, userService } = deps;

  const service: ParticipantService = {
    async addInitialCommander(tx, incidentId, userId) {
      // Fails with 409 USER_INACTIVE if the declarer was deactivated meanwhile, and takes the row lock that makes a
      // concurrent deactivation conflict with this declare (people plan section 3.4, AU-R15).
      await userService.lockActiveUser(tx, userId);
      await repo.insert(tx, { incidentId, userId, role: 'COMMANDER', addedById: userId });
    },

    getRole(incidentId, userId, opts = {}) {
      return repo.findRole(opts.tx ?? prisma, incidentId, userId);
    },

    async requireIncidentRole(incidentId, userId, roles, opts = {}) {
      const actualRole = await service.getRole(incidentId, userId, opts);
      if (actualRole === null || !roles.includes(actualRole)) {
        throw forbidden('You do not have the incident role required for this', 'FORBIDDEN', {
          requiredRoles: [...roles],
          actualRole,
        });
      }
      return actualRole;
    },

    async getCommander(incidentId) {
      const commanders = await service.getCommanders([incidentId]);
      const commander = commanders.get(incidentId);
      if (!commander) throw new Error(`Incident ${incidentId} has no commander`);
      return commander;
    },

    async getCommanders(incidentIds) {
      const result = new Map<string, UserSummary>();
      const unique = [...new Set(incidentIds)];
      if (unique.length === 0) return result;
      for (const row of await repo.findCommanders(prisma, unique)) result.set(row.incidentId, row.user);
      return result;
    },

    async listOpenIncidentsCommandedBy(userId, opts = {}) {
      const rows = await repo.listOpenCommandedBy(opts.tx ?? prisma, userId);
      return rows.map((r) => ({ id: r.id, number: formatIncidentNumber(r.seq) }));
    },
  };
  return service;
}

// ---- Write skeleton (people plan section 4.5) ----

/** The logged-in user performing a write (`req.user`). */
export type Actor = Express.AuthUser;

/** What a write flow body gets: everything is read under the incident row lock, in the same transaction. */
export interface WriteContext {
  tx: Tx;
  /** The after-commit queue of this transaction: queue people events here. */
  events: PendingEvents;
  actor: Actor;
  /** The incident, read after taking its lock. No status check yet: the body calls `assertWritable` at the right step. */
  incident: IncidentCore;
  /** Current participants (with account state), fresh under the lock. */
  ps: ParticipantState[];
  /** One instant for the whole change: row timestamps, the timeline entry and the event. */
  now: Date;
}

export type ParticipantWriteRunner = <T>(
  incidentId: string,
  actor: Actor,
  body: (ctx: WriteContext) => Promise<T>,
) => Promise<T>;

export interface ParticipantWriteRunnerDeps {
  transactions: TransactionRunner;
  incidentService: Pick<IncidentService, 'lockForUpdate'>;
  clock: Clock;
  logger: Logger;
}

/** `{ id, name }` snapshot of a person for timeline `details` (contract C4). */
export const userRef = (u: { id: string; name: string }): UserRef => ({ id: u.id, name: u.name });

/**
 * The one way every people write starts and ends, so the check order (C1) and PE-R13 / PE-R14 cannot drift:
 * one transaction, lock the incident row (`404`), load the participants under the lock, run the flow body, commit,
 * then the after-commit queue emits the events. A unique-index violation (`P2002`) means two writers raced past
 * the lock: nothing is kept and the caller gets `409 CONCURRENT_UPDATE`, which is safe to retry.
 */
export function createParticipantWriteRunner(deps: ParticipantWriteRunnerDeps): ParticipantWriteRunner {
  const { transactions, incidentService, clock, logger } = deps;
  return async (incidentId, actor, body) => {
    try {
      return await transactions.run(async (tx, events) => {
        const incident = await incidentService.lockForUpdate(tx, incidentId);
        const ps = await repo.loadState(tx, incidentId);
        return body({ tx, events, actor, incident, ps, now: clock() });
      });
    } catch (err) {
      if (isPrismaError(err, UNIQUE_VIOLATION)) {
        logger.warn(
          { event: 'participant.concurrent-update', actorId: actor.id, incidentId },
          'Concurrent people change',
        );
        throw conflict(
          PeopleErrorCode.CONCURRENT_UPDATE,
          'Someone else changed people on this incident. Try again',
        );
      }
      throw err;
    }
  };
}

// ---- peopleService: the endpoint flows (UC-1 to UC-8) ----

export interface PeopleServiceDeps {
  prisma: PrismaClient;
  clock: Clock;
  logger: Logger;
  transactions: TransactionRunner;
  incidentService: IncidentService;
  userService: UserService;
  timelineService: TimelineService;
  participantService: ParticipantService;
}

/**
 * The write and list flows behind the `/participants` and `/commander` endpoints. Kept apart from
 * `participantService` (the reads other modules use) because `incidentService` already depends on that one:
 * building the flows on top of both avoids a construction cycle. Every write goes through the write runner.
 */
export interface PeopleService {
  /** UC-8. Any logged-in user, any status. `404` for an unknown incident. */
  list(incidentId: string, query: PaginationQuery): Promise<Paginated<ParticipantView>>;
  /** UC-1. */
  join(actor: Actor, incidentId: string, role: JoinParticipantInput['role']): Promise<ParticipantView>;
  /** UC-5. */
  leave(actor: Actor, incidentId: string): Promise<void>;
  /** UC-2. */
  add(actor: Actor, incidentId: string, input: AddParticipantInput): Promise<ParticipantView>;
  /** UC-3, UC-4. */
  changeRole(
    actor: Actor,
    incidentId: string,
    userId: string,
    role: ChangeParticipantRoleInput['role'],
  ): Promise<ParticipantView>;
  /** UC-6. */
  remove(actor: Actor, incidentId: string, userId: string): Promise<void>;
  /** UC-7. */
  handoff(actor: Actor, incidentId: string, input: HandoffCommanderInput): Promise<HandoffResult>;
}

export function createPeopleService(deps: PeopleServiceDeps): PeopleService {
  const { prisma, logger, incidentService, timelineService, userService } = deps;
  const runWrite = createParticipantWriteRunner(deps);

  /** Info log of a committed change (spec section 10). Never logs free text. */
  const logWrite = (verb: string, actor: Actor, incidentId: string, targetUserId: string) =>
    logger.info(
      { event: `participant.${verb}`, actorId: actor.id, incidentId, targetUserId },
      'People change',
    );

  const eventContext = (ctx: WriteContext) => ({
    events: ctx.events,
    incidentId: ctx.incident.id,
    actorId: ctx.actor.id,
    occurredAt: ctx.now,
  });

  /**
   * Loads the user a request names (`404 NOT_FOUND` if unknown). A deactivated user is returned with
   * `isActive: false` instead of throwing, so the flow can answer 403 and INCIDENT_CLOSED before USER_INACTIVE (C1).
   */
  const loadTarget = async (tx: Tx, userId: string): Promise<TargetUser & { name: string }> => {
    try {
      const user = await userService.getActiveUserOrThrow(userId, { tx });
      return { id: user.id, name: user.name, isActive: true };
    } catch (err) {
      if (err instanceof AppError && err.code === PeopleErrorCode.USER_INACTIVE) {
        const name = (await userService.getSummariesByIds([userId], { tx })).get(userId)?.name ?? '';
        return { id: userId, name, isActive: false };
      }
      throw err;
    }
  };

  const viewOf = async (ctx: WriteContext, userId: string): Promise<ParticipantView> => {
    const view = await repo.findView(ctx.tx, ctx.incident.id, userId);
    if (!view) throw new Error(`Participant ${userId} vanished inside its own transaction`);
    return view;
  };

  return {
    async list(incidentId, query) {
      await incidentService.getIncidentOrThrow(incidentId);
      const { items, total } = await repo.listViews(prisma, incidentId, query);
      return { items, total, page: query.page, pageSize: query.pageSize };
    },

    async join(actor, incidentId, role) {
      const view = await runWrite(incidentId, actor, async (ctx) => {
        // Anyone logged in may join: no 403 step. Closed check, then the rules (C1).
        await incidentService.assertWritable(ctx.tx, incidentId);
        unwrap(checkJoin(ctx.ps, actor.id));
        await repo.create(ctx.tx, { incidentId, userId: actor.id, role, addedById: actor.id, now: ctx.now });
        await timelineService.record(ctx.tx, {
          incidentId,
          type: 'PARTICIPANT_JOINED',
          actorId: actor.id,
          occurredAt: ctx.now,
          details: { user: userRef(actor), role },
        });
        queueParticipantEvent(eventContext(ctx), 'participant.joined', { userId: actor.id, role });
        return viewOf(ctx, actor.id);
      });
      logWrite('joined', actor, incidentId, actor.id);
      return view;
    },

    async leave(actor, incidentId) {
      await runWrite(incidentId, actor, async (ctx) => {
        const { participant } = unwrap(findParticipant(ctx.ps, actor.id));
        await incidentService.assertWritable(ctx.tx, incidentId);
        unwrap(checkLeave(ctx.ps, actor.id));
        await repo.delete(ctx.tx, incidentId, actor.id);
        await timelineService.record(ctx.tx, {
          incidentId,
          type: 'PARTICIPANT_LEFT',
          actorId: actor.id,
          occurredAt: ctx.now,
          details: { user: userRef(actor), role: participant.role },
        });
        queueParticipantEvent(eventContext(ctx), 'participant.left', {
          userId: actor.id,
          role: participant.role,
        });
      });
      logWrite('left', actor, incidentId, actor.id);
    },

    async add(actor, incidentId, input) {
      const { userId, role } = input;
      const view = await runWrite(incidentId, actor, async (ctx) => {
        // Unknown user is 404 first; an inactive one is kept for checkAdd so 403 and 409 INCIDENT_CLOSED win (C1).
        const target = await loadTarget(ctx.tx, userId);
        unwrap(authorizeManage(ctx.ps, actor.id));
        await incidentService.assertWritable(ctx.tx, incidentId);
        unwrap(checkAdd(ctx.ps, target, role));
        await repo.create(ctx.tx, { incidentId, userId, role, addedById: actor.id, now: ctx.now });
        await timelineService.record(ctx.tx, {
          incidentId,
          type: 'PARTICIPANT_ADDED',
          actorId: actor.id,
          occurredAt: ctx.now,
          details: { user: userRef(target), role },
        });
        queueParticipantEvent(eventContext(ctx), 'participant.added', { userId, role });
        return viewOf(ctx, userId);
      });
      logWrite('added', actor, incidentId, userId);
      return view;
    },
    async changeRole(actor, incidentId, userId, role) {
      const { view, changed } = await runWrite(incidentId, actor, async (ctx) => {
        const { participant } = unwrap(findParticipant(ctx.ps, userId)); // 404 before 403 (C1)
        unwrap(authorizeRoleChange(ctx.ps, actor.id, userId, role));
        await incidentService.assertWritable(ctx.tx, incidentId);
        const check = checkRoleChange(ctx.ps, participant, role);
        if (!check.ok && check.code === 'NO_CHANGE') {
          // PE-R15: the role they already hold is a no-op: current view, no entry, no event.
          return { view: await viewOf(ctx, userId), changed: false };
        }
        unwrap(check);
        const name = (await userService.getSummariesByIds([userId], { tx: ctx.tx })).get(userId)?.name;
        if (name === undefined) throw new Error(`Participant ${userId} has no user row`);
        await repo.setRole(ctx.tx, incidentId, userId, role, ctx.now);
        const { from, to } = diffRole(participant.role, role);
        await timelineService.record(ctx.tx, {
          incidentId,
          type: 'PARTICIPANT_ROLE_CHANGED',
          actorId: actor.id,
          occurredAt: ctx.now,
          details: { user: userRef({ id: userId, name }), from, to },
        });
        queueParticipantEvent(eventContext(ctx), 'participant.role-changed', { userId, from, to });
        return { view: await viewOf(ctx, userId), changed: true };
      });
      if (changed) logWrite('role-changed', actor, incidentId, userId);
      return view;
    },
    async remove(actor, incidentId, userId) {
      await runWrite(incidentId, actor, async (ctx) => {
        const { participant } = unwrap(findParticipant(ctx.ps, userId));
        unwrap(authorizeManage(ctx.ps, actor.id));
        await incidentService.assertWritable(ctx.tx, incidentId);
        unwrap(checkRemove(ctx.ps, userId));
        const name = (await userService.getSummariesByIds([userId], { tx: ctx.tx })).get(userId)?.name;
        if (name === undefined) throw new Error(`Participant ${userId} has no user row`);
        await repo.delete(ctx.tx, incidentId, userId);
        await timelineService.record(ctx.tx, {
          incidentId,
          type: 'PARTICIPANT_REMOVED',
          actorId: actor.id,
          occurredAt: ctx.now,
          details: { user: userRef({ id: userId, name }), role: participant.role },
        });
        queueParticipantEvent(eventContext(ctx), 'participant.removed', { userId, role: participant.role });
      });
      logWrite('removed', actor, incidentId, userId);
    },
    async handoff(actor, incidentId, input) {
      const { userId, formerCommanderRole } = input;
      const result = await runWrite(incidentId, actor, async (ctx) => {
        const target = await loadTarget(ctx.tx, userId); // unknown user is 404 first (P9)
        const { path } = unwrap(authorizeHandoff(ctx.ps, actor));
        await incidentService.assertWritable(ctx.tx, incidentId);
        const plan = unwrap(planHandoff(ctx.ps, path, target, formerCommanderRole));

        // PE-R18: a write on the target's user row, so a concurrent deactivation conflicts with this change.
        await userService.lockActiveUser(ctx.tx, target.id);
        const oldNames = await userService.getSummariesByIds([plan.fromUserId], { tx: ctx.tx });
        const fromName = oldNames.get(plan.fromUserId)?.name;
        if (fromName === undefined) throw new Error(`Commander ${plan.fromUserId} has no user row`);

        // P4: demote the old IC, promote the target, then give the old IC the role they asked for. The
        // one-COMMANDER and one-COMMS_LEAD indexes never see two holders.
        await repo.setRole(ctx.tx, incidentId, plan.fromUserId, 'RESPONDER', ctx.now);
        if (plan.addTarget) {
          await repo.create(ctx.tx, {
            incidentId,
            userId: target.id,
            role: 'COMMANDER',
            addedById: actor.id,
            now: ctx.now,
          });
        } else {
          await repo.setRole(ctx.tx, incidentId, target.id, 'COMMANDER', ctx.now);
        }
        if (plan.formerRole !== 'RESPONDER') {
          await repo.setRole(ctx.tx, incidentId, plan.fromUserId, plan.formerRole, ctx.now);
        }

        const to = userRef(target);
        if (plan.addTarget) {
          await timelineService.record(ctx.tx, {
            incidentId,
            type: 'PARTICIPANT_ADDED',
            actorId: actor.id,
            occurredAt: ctx.now,
            details: { user: to, role: 'COMMANDER' },
          });
        }
        await timelineService.record(ctx.tx, {
          incidentId,
          type: 'COMMANDER_CHANGED',
          actorId: actor.id,
          occurredAt: ctx.now,
          details: {
            from: userRef({ id: plan.fromUserId, name: fromName }),
            to,
            formerCommanderRole: plan.formerRole,
          },
        });
        // A hand-off or reassign emits only this event, never role-changed or added (spec section 9.1).
        queueParticipantEvent(eventContext(ctx), 'participant.commander-changed', {
          fromUserId: plan.fromUserId,
          toUserId: target.id,
          formerCommanderRole: plan.formerRole,
        });
        return {
          fromUserId: plan.fromUserId,
          commander: await viewOf(ctx, target.id),
          formerCommander: await viewOf(ctx, plan.fromUserId),
        };
      });
      logWrite('commander-changed', actor, incidentId, userId);
      return { commander: result.commander, formerCommander: result.formerCommander };
    },
  };
}
