import type { IncidentRole, UserSummary } from '@im/shared';
import { formatIncidentNumber } from '@im/shared';
import type { PrismaClient } from '@prisma/client';
import type { Tx } from '../../common/db';
import { forbidden } from '../../common/errors';
import type { CommanderCheck } from '../auth/ports/commander-check';
import type { UserService } from '../auth/users.service';
import { participantsRepository as repo } from './participants.repository';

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
  /** ICs of many incidents: one participant query plus one user query. Incidents without an IC are absent. */
  getCommanders(incidentIds: readonly string[]): Promise<Map<string, UserSummary>>;
}

export interface ParticipantServiceDeps {
  prisma: PrismaClient;
  userService: Pick<UserService, 'getSummariesByIds' | 'lockActiveUser'>;
}

export function createParticipantService(deps: ParticipantServiceDeps): ParticipantService {
  const { prisma, userService } = deps;

  const service: ParticipantService = {
    async addInitialCommander(tx, incidentId, userId) {
      // Fails with 409 USER_INACTIVE if the declarer was deactivated meanwhile, and takes the row lock that makes a
      // concurrent deactivation conflict with this declare (people plan section 3.4, AU-R15).
      await userService.lockActiveUser(tx, userId);
      await repo.insert(tx, { incidentId, userId, role: 'COMMANDER' });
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
      const rows = await repo.findCommanders(prisma, unique);
      const users = await userService.getSummariesByIds(rows.map((r) => r.userId));
      for (const row of rows) {
        const user = users.get(row.userId);
        if (user) result.set(row.incidentId, user);
      }
      return result;
    },

    async listOpenIncidentsCommandedBy(userId, opts = {}) {
      const rows = await repo.listOpenCommandedBy(opts.tx ?? prisma, userId);
      return rows.map((r) => ({ id: r.id, number: formatIncidentNumber(r.seq) }));
    },
  };
  return service;
}
