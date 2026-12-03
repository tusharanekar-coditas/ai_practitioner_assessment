import type { IncidentListQuery, IncidentStatus, Severity } from '@im/shared';
import { ACTIVE_STATUSES } from '@im/shared';
import type { Incident } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { Db, Tx } from '../../common/db';
import type { IncidentRow } from './incidents.mapper';

const withServices = { services: { include: { service: true } } } satisfies Prisma.IncidentInclude;

/** Values as typed enum parameters (`$1::"Severity"`): Postgres has no `enum = text` operator. */
function enumList(type: 'IncidentStatus' | 'Severity', values: readonly string[]): Prisma.Sql {
  const cast = Prisma.raw(`"${type}"`);
  return Prisma.join(values.map((v) => Prisma.sql`${v}::${cast}`));
}

/** Filters of `GET /incidents` (UC-6) as SQL conditions on `incidents i`. */
function listConditions(query: Pick<IncidentListQuery, 'status' | 'severity' | 'serviceId'>): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];
  if (query.status) conditions.push(Prisma.sql`i.status IN (${enumList('IncidentStatus', query.status)})`);
  if (query.severity) conditions.push(Prisma.sql`i.severity IN (${enumList('Severity', query.severity)})`);
  if (query.serviceId) {
    const ids = Prisma.join(query.serviceId.map((id) => Prisma.sql`${id}::uuid`));
    conditions.push(
      Prisma.sql`EXISTS (SELECT 1 FROM incident_services s WHERE s.incident_id = i.id AND s.service_id IN (${ids}))`,
    );
  }
  return conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;
}

export interface NewIncident {
  title: string;
  summary: string;
  severity: Severity;
  status: IncidentStatus;
  declaredById: string;
  /** Set from the injected clock, so `createdAt` matches the timeline entry. */
  now: Date;
  serviceIds: string[];
}

/**
 * Prisma queries for `Incident` (no business rules). Every function takes the client (`prisma` or a transaction)
 * first, like `tx` in CONTEXT.md section 10 C3. The raw SQL here is covered by the integration tests.
 */
export const incidentsRepository = {
  findById(db: Db, id: string): Promise<Incident | null> {
    return db.incident.findUnique({ where: { id } });
  },

  /** By readable number (`seq`), e.g. `42` for `INC-0042`. */
  findBySeq(db: Db, seq: number): Promise<Incident | null> {
    return db.incident.findUnique({ where: { seq } });
  },

  /**
   * Takes the row lock `SELECT ... FOR UPDATE` on one incident (plan P4, IN-R14). Returns whether the row exists.
   * Writers on the same incident queue behind each other; the lock is released when the transaction ends.
   */
  async lockRow(tx: Tx, id: string): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>(
      Prisma.sql`SELECT id FROM incidents WHERE id = ${id}::uuid FOR UPDATE`,
    );
    return rows.length > 0;
  },

  /** The incident with its linked services, by id. */
  findRowById(db: Db, id: string): Promise<IncidentRow | null> {
    return db.incident.findUnique({ where: { id }, include: withServices });
  },

  /** The incident with its linked services, by readable number. */
  findRowBySeq(db: Db, seq: number): Promise<IncidentRow | null> {
    return db.incident.findUnique({ where: { seq }, include: withServices });
  },

  /** The incidents with their linked services, in the order of `ids` (unknown IDs are skipped). */
  async findRowsByIds(db: Db, ids: string[]): Promise<IncidentRow[]> {
    if (ids.length === 0) return [];
    const rows = await db.incident.findMany({ where: { id: { in: ids } }, include: withServices });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [row] : [];
    });
  },

  /**
   * One page of incident IDs plus the total for `GET /incidents` (plan P3). Prisma cannot order by "active first", so
   * one raw query does: active statuses first, then the rest, each group by `created_at` (and `seq` as tie-breaker)
   * in the requested direction. The caller then loads the rows with Prisma.
   */
  async listPage(db: Db, query: IncidentListQuery): Promise<{ ids: string[]; total: number }> {
    const where = listConditions(query);
    const dir = Prisma.raw(query.sort === 'createdAt:asc' ? 'ASC' : 'DESC');
    const active = enumList('IncidentStatus', ACTIVE_STATUSES);
    const offset = (query.page - 1) * query.pageSize;

    const [idRows, countRows] = await Promise.all([
      db.$queryRaw<{ id: string }[]>(
        Prisma.sql`SELECT i.id FROM incidents i ${where}
          ORDER BY CASE WHEN i.status IN (${active}) THEN 0 ELSE 1 END, i.created_at ${dir}, i.seq ${dir}
          LIMIT ${query.pageSize} OFFSET ${offset}`,
      ),
      db.$queryRaw<{ count: bigint }[]>(Prisma.sql`SELECT count(*) AS count FROM incidents i ${where}`),
    ]);
    return { ids: idRows.map((r) => r.id), total: Number(countRows[0]?.count ?? 0) };
  },

  /** Inserts the incident and its service links. `seq` comes from the database sequence (P1). */
  async create(tx: Tx, data: NewIncident): Promise<Incident> {
    return tx.incident.create({
      data: {
        title: data.title,
        summary: data.summary,
        severity: data.severity,
        status: data.status,
        declaredById: data.declaredById,
        createdAt: data.now,
        updatedAt: data.now,
        services: { create: data.serviceIds.map((serviceId) => ({ serviceId, addedAt: data.now })) },
      },
    });
  },

  /**
   * One page for the stakeholder status view. `ACTIVE`: active statuses, newest `createdAt` first. `RECENTLY_RESOLVED`:
   * `RESOLVED` with `resolvedAt >= resolvedSince`, newest `resolvedAt` first. `seq` breaks ties.
   */
  async listForStatusView(
    db: Db,
    q: { section: 'ACTIVE' | 'RECENTLY_RESOLVED'; resolvedSince?: Date; page: number; pageSize: number },
  ): Promise<{ rows: IncidentRow[]; total: number }> {
    const where: Prisma.IncidentWhereInput =
      q.section === 'ACTIVE'
        ? { status: { in: [...ACTIVE_STATUSES] } }
        : { status: 'RESOLVED', resolvedAt: { gte: q.resolvedSince } };
    const orderBy: Prisma.IncidentOrderByWithRelationInput[] =
      q.section === 'ACTIVE'
        ? [{ createdAt: 'desc' }, { seq: 'desc' }]
        : [{ resolvedAt: 'desc' }, { seq: 'desc' }];
    const [rows, total] = await Promise.all([
      db.incident.findMany({
        where,
        orderBy,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: withServices,
      }),
      db.incident.count({ where }),
    ]);
    return { rows, total };
  },

  /** Updates columns of one incident (the caller holds the row lock). */
  update(tx: Tx, id: string, data: Prisma.IncidentUpdateInput): Promise<Incident> {
    return tx.incident.update({ where: { id }, data });
  },

  /** IDs of the services linked to the incident. */
  async listServiceIds(db: Db, incidentId: string): Promise<string[]> {
    const rows = await db.incidentService.findMany({ where: { incidentId }, select: { serviceId: true } });
    return rows.map((r) => r.serviceId);
  },

  /** Removes and adds service links (the caller holds the row lock and has already diffed the sets). */
  async applyServiceChanges(
    tx: Tx,
    incidentId: string,
    changes: { added: string[]; removed: string[]; now: Date },
  ): Promise<void> {
    if (changes.removed.length > 0) {
      await tx.incidentService.deleteMany({ where: { incidentId, serviceId: { in: changes.removed } } });
    }
    if (changes.added.length > 0) {
      await tx.incidentService.createMany({
        data: changes.added.map((serviceId) => ({ incidentId, serviceId, addedAt: changes.now })),
      });
    }
  },

  /** Active incidents counted by severity, and the `RESOLVED` ones waiting to be closed (UC-8). */
  async countForStats(
    db: Db,
  ): Promise<{ bySeverity: { severity: Severity; count: number }[]; resolvedAwaitingClose: number }> {
    const [groups, resolvedAwaitingClose] = await Promise.all([
      db.incident.groupBy({
        by: ['severity'],
        where: { status: { in: [...ACTIVE_STATUSES] } },
        _count: { _all: true },
      }),
      db.incident.count({ where: { status: 'RESOLVED' } }),
    ]);
    return {
      bySeverity: groups.map((g) => ({ severity: g.severity, count: g._count._all })),
      resolvedAwaitingClose,
    };
  },

  async exists(db: Db, id: string): Promise<boolean> {
    return (await db.incident.count({ where: { id } })) > 0;
  },
};
