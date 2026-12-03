import type {
  ChangeSeverityInput,
  ChangeStatusInput,
  DeclareIncidentInput,
  IncidentDetail,
  IncidentListQuery,
  IncidentRole,
  IncidentStats,
  IncidentSummary,
  Paginated,
  ReplaceServicesInput,
  UpdateIncidentInput,
} from '@im/shared';
import { IncidentErrorCode, parseIncidentRef } from '@im/shared';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { Clock } from '../../common/clock';
import type { Db, Tx, TransactionRunner } from '../../common/db';
import { badRequest, conflict, notFound } from '../../common/errors';
import type { UserService } from '../auth/users.service';
import type { ParticipantService } from '../people';
import type { PostmortemGate, TimelineService } from '../timeline-postmortem';
import type { IncidentCore, IncidentRow, StatusViewIncident } from './incidents.mapper';
import { checkStatusTransition, diffDetails, diffServices, statusTimestamps } from './incidents.domain';
import {
  toIncidentCore,
  toIncidentDetail,
  toIncidentSummary,
  toStatusViewIncident,
} from './incidents.mapper';
import { incidentsRepository as repo } from './incidents.repository';
import type { ServicesService } from './services.service';

export interface StatusViewQuery {
  section: 'ACTIVE' | 'RECENTLY_RESOLVED';
  /** Required for `RECENTLY_RESOLVED`. */
  resolvedSince?: Date;
  page: number;
  pageSize: number;
}

/** The logged-in user performing an action (`req.user`). */
type Actor = Express.AuthUser;

export interface IncidentServiceDeps {
  prisma: PrismaClient;
  clock: Clock;
  logger: Logger;
  transactions: TransactionRunner;
  userService: Pick<UserService, 'getSummariesByIds'>;
  participantService: ParticipantService;
  timelineService: TimelineService;
  servicesService: ServicesService;
  postmortemGate: PostmortemGate;
}

/**
 * `incidentService` (CONTEXT.md section 10 C3): the ports other modules use plus the incident flows of this module.
 * Flows follow plan section 5.2: lock, role check, Closed check, rule check, write + timeline entry, queue events.
 */
export interface IncidentService {
  // ---- Ports for other modules (spec section 11.1) ----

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
  /**
   * Incidents for the stakeholder status view (COM-3), used by `communications`. `ACTIVE`: active statuses, newest
   * first. `RECENTLY_RESOLVED`: `RESOLVED` with `resolvedAt >= resolvedSince` (required), newest resolved first.
   * Each item carries its services as `{ id, name }`.
   */
  listForStatusView(query: StatusViewQuery): Promise<Paginated<StatusViewIncident>>;

  // ---- Flows ----

  /**
   * UC-8. Dashboard counts: active incidents by severity (missing severities are `0`) and how many are `RESOLVED`,
   * waiting to be closed (OQ-2). Any logged-in user.
   */
  stats(): Promise<IncidentStats>;
  /**
   * UC-6. Filters by status, severity and service; active incidents first, then the rest, each newest first (or
   * oldest first with `sort=createdAt:asc`). Any logged-in user (IN-R15).
   */
  list(query: IncidentListQuery): Promise<Paginated<IncidentSummary>>;
  /**
   * UC-7. `ref` is the UUID or the readable number (`INC-0042`, any case, leading zeros optional). Every logged-in
   * user can read every incident (OQ-6); `viewer` shows what *this* user may do. Unknown incident: `404`.
   */
  getDetail(actor: Actor, ref: string): Promise<IncidentDetail>;

  /**
   * UC-2. IC only (no Admin override, OQ-7). Same severity is a no-op (`200`, nothing recorded). Check order:
   * `404` -> `403` -> `409 INCIDENT_CLOSED`. Records `SEVERITY_CHANGED` and queues `incident.severity-changed`.
   */
  changeSeverity(actor: Actor, incidentId: string, input: ChangeSeverityInput): Promise<IncidentDetail>;

  /**
   * UC-3. IC only. Lifecycle per IN-R6 (`409 INVALID_TRANSITION` with `{ from, to, allowed }`); `RESOLVED` to `CLOSED`
   * also needs `postmortemGate.canClose` (`409 POSTMORTEM_REQUIRED`), called in the same transaction with the locked
   * severity. Sets `resolvedAt` / `closedAt` per IN-R8. Records `STATUS_CHANGED`, queues `incident.status-changed`.
   */
  changeStatus(actor: Actor, incidentId: string, input: ChangeStatusInput): Promise<IncidentDetail>;

  /**
   * UC-4. IC or Responder. Replaces the affected services with the full new list (1 to 20). Same set is a no-op.
   * Added services must be active (`400 INVALID_SERVICE`, after the `403`); an archived service already linked may
   * stay (IN-R10). Records `SERVICES_CHANGED` with name snapshots, queues `incident.details-updated`.
   */
  replaceServices(actor: Actor, incidentId: string, input: ReplaceServicesInput): Promise<IncidentDetail>;

  /**
   * UC-5. IC or Responder edit `title` and / or `summary` (OQ-3). Values equal to the current ones are a no-op.
   * Records `INCIDENT_DETAILS_CHANGED` with `from` / `to` of the changed fields only; the event lists the field names.
   */
  updateDetails(actor: Actor, incidentId: string, input: UpdateIncidentInput): Promise<IncidentDetail>;

  /** UC-1. Any active user. The declarer becomes the IC. Returns the new `IncidentDetail` (`201`). */
  declare(actor: Actor, input: DeclareIncidentInput): Promise<IncidentDetail>;
}

/** `409 INCIDENT_CLOSED`: closed incidents are read-only (IN-R11). */
export const incidentClosed = () =>
  conflict(IncidentErrorCode.INCIDENT_CLOSED, 'Closed incidents are read-only');

export function createIncidentService(deps: IncidentServiceDeps): IncidentService {
  const {
    prisma,
    clock,
    logger,
    transactions,
    userService,
    participantService,
    timelineService,
    servicesService,
    postmortemGate,
  } = deps;

  async function load(db: Db, incidentId: string): Promise<IncidentCore> {
    const row = await repo.findById(db, incidentId);
    if (!row) throw notFound('Incident not found');
    return toIncidentCore(row);
  }

  /** Builds the `IncidentDetail` of a loaded row for one viewer: IC, declarer and the viewer's role (UC-7). */
  async function buildDetail(row: IncidentRow, viewerId: string): Promise<IncidentDetail> {
    const [commander, users, role] = await Promise.all([
      participantService.getCommander(row.id),
      userService.getSummariesByIds([row.declaredById]),
      participantService.getRole(row.id, viewerId),
    ]);
    const declaredBy = users.get(row.declaredById);
    if (!declaredBy) throw new Error(`Incident ${row.id} has an unknown declarer`);
    return toIncidentDetail(row, { commander, declaredBy, role });
  }

  async function detailById(incidentId: string, viewerId: string): Promise<IncidentDetail> {
    const row = await repo.findRowById(prisma, incidentId);
    if (!row) throw notFound('Incident not found');
    return buildDetail(row, viewerId);
  }

  /**
   * First steps of every write flow (plan section 5.2, IN-R14, IN-R18): lock the row (`404`), check the incident role
   * under the lock (`403`), then refuse a `CLOSED` incident (`409 INCIDENT_CLOSED`).
   */
  async function lockAndAuthorize(
    tx: Tx,
    actor: Actor,
    incidentId: string,
    roles: readonly IncidentRole[],
  ): Promise<IncidentCore> {
    const incident = await service.lockForUpdate(tx, incidentId);
    await participantService.requireIncidentRole(incidentId, actor.id, roles, { tx });
    if (incident.status === 'CLOSED') throw incidentClosed();
    return incident;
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

    async listForStatusView(query) {
      if (query.section === 'RECENTLY_RESOLVED' && !query.resolvedSince) {
        throw new Error('listForStatusView: resolvedSince is required for RECENTLY_RESOLVED');
      }
      const { rows, total } = await repo.listForStatusView(prisma, query);
      return { items: rows.map(toStatusViewIncident), total, page: query.page, pageSize: query.pageSize };
    },

    async stats() {
      const { bySeverity, resolvedAwaitingClose } = await repo.countForStats(prisma);
      const active = { SEV1: 0, SEV2: 0, SEV3: 0, SEV4: 0, total: 0 };
      for (const { severity, count } of bySeverity) {
        active[severity] = count;
        active.total += count;
      }
      return { active, resolvedAwaitingClose };
    },

    async list(query) {
      const { ids, total } = await repo.listPage(prisma, query);
      const [rows, commanders] = await Promise.all([
        repo.findRowsByIds(prisma, ids),
        participantService.getCommanders(ids),
      ]);
      const items = rows.map((row) => {
        const commander = commanders.get(row.id);
        if (!commander) throw new Error(`Incident ${row.id} has no commander`);
        return toIncidentSummary(row, commander);
      });
      return { items, total, page: query.page, pageSize: query.pageSize };
    },

    async getDetail(actor, ref) {
      const parsed = parseIncidentRef(ref);
      if (!parsed) throw badRequest('Use an incident number such as INC-0042 or an incident id');
      const row =
        parsed.kind === 'uuid'
          ? await repo.findRowById(prisma, parsed.id)
          : await repo.findRowBySeq(prisma, parsed.seq);
      if (!row) throw notFound('Incident not found');
      return buildDetail(row, actor.id);
    },

    async changeSeverity(actor, incidentId, input) {
      const changed = await transactions.run(async (tx, events) => {
        const incident = await lockAndAuthorize(tx, actor, incidentId, ['COMMANDER']);
        if (incident.severity === input.severity) return false; // IN-R13: no write, no entry, no event
        const now = clock();
        await repo.update(tx, incidentId, { severity: input.severity, updatedAt: now });
        await timelineService.record(tx, {
          incidentId,
          type: 'SEVERITY_CHANGED',
          actorId: actor.id,
          occurredAt: now,
          details: {
            from: incident.severity,
            to: input.severity,
            ...(input.note ? { note: input.note } : {}),
          },
        });
        events.queue('incident.severity-changed', {
          incidentId,
          actorId: actor.id,
          occurredAt: now.toISOString(),
          number: incident.number,
          from: incident.severity,
          to: input.severity,
          status: incident.status,
        });
        return true;
      });
      // Never log the note (spec section 12).
      if (changed) {
        logger.info(
          { event: 'incident.severity-changed', actorId: actor.id, incidentId },
          'Incident severity changed',
        );
      }
      return detailById(incidentId, actor.id);
    },

    async changeStatus(actor, incidentId, input) {
      await transactions.run(async (tx, events) => {
        const incident = await lockAndAuthorize(tx, actor, incidentId, ['COMMANDER']);
        const from = incident.status;
        const to = input.status;

        const check = checkStatusTransition(from, to);
        if (!check.ok) {
          throw conflict(
            check.code === 'INCIDENT_CLOSED'
              ? IncidentErrorCode.INCIDENT_CLOSED
              : IncidentErrorCode.INVALID_TRANSITION,
            check.code === 'INCIDENT_CLOSED'
              ? 'Closed incidents are read-only'
              : 'This status change is not allowed',
            { from, to, allowed: check.allowed },
          );
        }

        // Close gate (rule 4, IN-R7): same transaction, severity read under the lock.
        if (to === 'CLOSED') {
          const gate = await postmortemGate.canClose(tx, { incidentId, severity: incident.severity });
          if (!gate.ok) {
            throw conflict(
              IncidentErrorCode.POSTMORTEM_REQUIRED,
              'A postmortem must be published before this incident can be closed',
              gate.details,
            );
          }
        }

        const now = clock();
        const times = statusTimestamps(from, to, now, incident);
        await repo.update(tx, incidentId, {
          status: to,
          resolvedAt: times.resolvedAt,
          closedAt: times.closedAt,
          updatedAt: now,
        });
        await timelineService.record(tx, {
          incidentId,
          type: 'STATUS_CHANGED',
          actorId: actor.id,
          occurredAt: now,
          details: {
            from,
            to,
            isRegression: check.isRegression,
            ...(input.note ? { note: input.note } : {}),
          },
        });
        events.queue('incident.status-changed', {
          incidentId,
          actorId: actor.id,
          occurredAt: now.toISOString(),
          number: incident.number,
          from,
          to,
          severity: incident.severity,
        });
      });
      logger.info(
        { event: 'incident.status-changed', actorId: actor.id, incidentId },
        'Incident status changed',
      );
      return detailById(incidentId, actor.id);
    },

    async replaceServices(actor, incidentId, input) {
      await transactions.run(async (tx, events) => {
        const incident = await lockAndAuthorize(tx, actor, incidentId, ['COMMANDER', 'RESPONDER']);
        const currentIds = await repo.listServiceIds(tx, incidentId);
        const { added, removed } = diffServices(currentIds, input.serviceIds);
        if (added.length === 0 && removed.length === 0) return; // IN-R13: no write, no entry, no event

        const known = new Map(
          (await servicesService.findByIds(tx, [...added, ...removed])).map((s) => [s.id, s]),
        );
        const bad = added.filter((id) => !known.get(id)?.isActive);
        if (bad.length > 0) {
          throw badRequest(
            'One or more services are unknown or archived',
            { serviceIds: bad },
            IncidentErrorCode.INVALID_SERVICE,
          );
        }

        const now = clock();
        await repo.applyServiceChanges(tx, incidentId, { added, removed, now });
        await repo.update(tx, incidentId, { updatedAt: now });
        const snapshot = (ids: string[]) =>
          ids.flatMap((id) => {
            const s = known.get(id);
            return s ? [{ id: s.id, name: s.name }] : [];
          });
        await timelineService.record(tx, {
          incidentId,
          type: 'SERVICES_CHANGED',
          actorId: actor.id,
          occurredAt: now,
          details: { added: snapshot(added), removed: snapshot(removed) },
        });
        events.queue('incident.details-updated', {
          incidentId,
          actorId: actor.id,
          occurredAt: now.toISOString(),
          number: incident.number,
          fields: ['services'],
          severity: incident.severity,
          status: incident.status,
        });
      });
      return detailById(incidentId, actor.id);
    },

    async updateDetails(actor, incidentId, input) {
      await transactions.run(async (tx, events) => {
        const incident = await lockAndAuthorize(tx, actor, incidentId, ['COMMANDER', 'RESPONDER']);
        const row = await repo.findById(tx, incidentId);
        if (!row) throw notFound('Incident not found');
        const changes = diffDetails({ title: row.title, summary: row.summary }, input);
        const fields = Object.keys(changes) as ('title' | 'summary')[];
        if (fields.length === 0) return; // IN-R13: no write, no entry, no event

        const now = clock();
        await repo.update(tx, incidentId, {
          ...(changes.title ? { title: changes.title.to } : {}),
          ...(changes.summary ? { summary: changes.summary.to } : {}),
          updatedAt: now,
        });
        await timelineService.record(tx, {
          incidentId,
          type: 'INCIDENT_DETAILS_CHANGED',
          actorId: actor.id,
          occurredAt: now,
          details: { changes },
        });
        // Field names only: no title or summary text in events (spec section 8.2).
        events.queue('incident.details-updated', {
          incidentId,
          actorId: actor.id,
          occurredAt: now.toISOString(),
          number: incident.number,
          fields,
          severity: incident.severity,
          status: incident.status,
        });
      });
      return detailById(incidentId, actor.id);
    },

    async declare(actor, input) {
      const incidentId = await transactions.run(async (tx, events) => {
        // Services are checked before the insert, so INVALID_SERVICE uses no incident number (plan 5.3).
        const found = await servicesService.findActiveByIds(tx, input.serviceIds);
        const foundIds = new Set(found.map((s) => s.id));
        const bad = input.serviceIds.filter((id) => !foundIds.has(id));
        if (bad.length > 0) {
          throw badRequest(
            'One or more services are unknown or archived',
            { serviceIds: bad },
            IncidentErrorCode.INVALID_SERVICE,
          );
        }

        const now = clock();
        const row = await repo.create(tx, {
          title: input.title,
          summary: input.summary,
          severity: input.severity,
          status: 'INVESTIGATING',
          declaredById: actor.id,
          now,
          serviceIds: input.serviceIds,
        });
        await participantService.addInitialCommander(tx, row.id, actor.id);
        await timelineService.record(tx, {
          incidentId: row.id,
          type: 'INCIDENT_DECLARED',
          actorId: actor.id,
          occurredAt: now,
          details: {
            title: row.title,
            severity: row.severity,
            status: row.status,
            summary: row.summary,
            // Snapshots, in the order the caller listed them.
            services: input.serviceIds.flatMap((id) => {
              const s = found.find((f) => f.id === id);
              return s ? [{ id: s.id, name: s.name }] : [];
            }),
            commander: { id: actor.id, name: actor.name },
          },
        });
        events.queue('incident.declared', {
          incidentId: row.id,
          actorId: actor.id,
          occurredAt: now.toISOString(),
          number: toIncidentCore(row).number,
          severity: row.severity,
          status: row.status,
        });
        return row.id;
      });
      return detailById(incidentId, actor.id);
    },
  };
  return service;
}
