import { IncidentErrorCode } from '@im/shared';
import type { PrismaClient } from '@prisma/client';
import type { Db, Tx } from '../../common/db';
import { conflict, notFound } from '../../common/errors';
import type { IncidentCore } from './incidents.mapper';
import { toIncidentCore } from './incidents.mapper';
import { incidentsRepository as repo } from './incidents.repository';

export interface IncidentServiceDeps {
  prisma: PrismaClient;
}

/**
 * `incidentService` (CONTEXT.md section 10 C3). This file starts with the ports other modules use; the write flows
 * and read models of the `incidents` module are added to the same object in later tasks.
 */
export interface IncidentService {
  /** `404 NOT_FOUND` if missing. Pass `tx` to read inside the caller's transaction. */
  getIncidentOrThrow(incidentId: string, opts?: { tx?: Tx }): Promise<IncidentCore>;
  /**
   * Takes `SELECT ... FOR UPDATE` on the incident row and returns it (`404` if missing). No status check.
   * Every write flow takes this lock first (IN-R14), so writes on one incident are serialized.
   */
  lockForUpdate(tx: Tx, incidentId: string): Promise<IncidentCore>;
  /** `lockForUpdate` plus `409 INCIDENT_CLOSED` if the incident is `CLOSED` (rule 7). A concurrent Close makes this wait. */
  assertWritable(tx: Tx, incidentId: string): Promise<IncidentCore>;
  /** Every logged-in user can view every incident (OQ-6, contract C2). `NOT_FOUND` only if it does not exist. */
  canView(userId: string, incidentId: string): Promise<'OK' | 'NOT_FOUND'>;
}

/** `409 INCIDENT_CLOSED`: closed incidents are read-only (IN-R11). */
export const incidentClosed = () =>
  conflict(IncidentErrorCode.INCIDENT_CLOSED, 'Closed incidents are read-only');

export function createIncidentService(deps: IncidentServiceDeps): IncidentService {
  const { prisma } = deps;

  async function load(db: Db, incidentId: string): Promise<IncidentCore> {
    const row = await repo.findById(db, incidentId);
    if (!row) throw notFound('Incident not found');
    return toIncidentCore(row);
  }

  const service: IncidentService = {
    getIncidentOrThrow(incidentId, opts = {}) {
      return load(opts.tx ?? prisma, incidentId);
    },

    async lockForUpdate(tx, incidentId) {
      if (!(await repo.lockRow(tx, incidentId))) throw notFound('Incident not found');
      // Read after the lock: a writer we waited for has committed, so this sees its changes (Read Committed).
      return load(tx, incidentId);
    },

    async assertWritable(tx, incidentId) {
      const incident = await service.lockForUpdate(tx, incidentId);
      if (incident.status === 'CLOSED') throw incidentClosed();
      return incident;
    },

    async canView(_userId, incidentId) {
      return (await repo.exists(prisma, incidentId)) ? 'OK' : 'NOT_FOUND';
    },
  };
  return service;
}
