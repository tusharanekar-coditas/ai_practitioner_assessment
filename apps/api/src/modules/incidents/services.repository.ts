import type { ServiceDetail, ServiceStatusFilter } from '@im/shared';
import type { Service } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { Db } from '../../common/db';

/** Maps a `services` row to the public `ServiceDetail` (spec section 5.6). */
export function toServiceDetail(row: Service): ServiceDetail {
  return {
    id: row.id,
    name: row.name,
    isActive: row.isActive,
    description: row.description,
    owningTeam: row.owningTeam,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface ServiceSearch {
  q?: string;
  status: ServiceStatusFilter;
  page: number;
  pageSize: number;
}

/** Escapes `%`, `_` and `\` so user text matches literally inside `ILIKE ... ESCAPE '\'`. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Prisma queries for `Service` (no business rules). Every function takes the client (`prisma` or a transaction)
 * first, like `tx` in CONTEXT.md section 10 C3.
 */
export const servicesRepository = {
  findById(db: Db, id: string): Promise<Service | null> {
    return db.service.findUnique({ where: { id } });
  },

  /** Services with these IDs, active or archived. Unknown IDs are absent. */
  findByIds(db: Db, ids: string[]): Promise<Service[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return db.service.findMany({ where: { id: { in: ids } } });
  },

  create(db: Db, data: { name: string; description: string | null; owningTeam: string }): Promise<Service> {
    return db.service.create({ data });
  },

  update(db: Db, id: string, data: Prisma.ServiceUpdateInput): Promise<Service> {
    return db.service.update({ where: { id }, data });
  },

  /**
   * One page ordered by `lower(name)` (plan 5.3 Catalog). Prisma cannot order by an expression, so one raw query
   * picks the page of IDs and the total, then Prisma loads the rows in that order.
   */
  async search(db: Db, search: ServiceSearch): Promise<{ items: Service[]; total: number }> {
    const conditions: Prisma.Sql[] = [];
    if (search.status === 'ACTIVE') conditions.push(Prisma.sql`is_active = true`);
    if (search.status === 'ARCHIVED') conditions.push(Prisma.sql`is_active = false`);
    if (search.q) conditions.push(Prisma.sql`name ILIKE ${likePattern(search.q)} ESCAPE '\\'`);
    const where =
      conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;

    const offset = (search.page - 1) * search.pageSize;
    const [idRows, countRows] = await Promise.all([
      db.$queryRaw<{ id: string }[]>(
        Prisma.sql`SELECT id FROM services ${where} ORDER BY lower(name), id LIMIT ${search.pageSize} OFFSET ${offset}`,
      ),
      db.$queryRaw<{ count: bigint }[]>(Prisma.sql`SELECT count(*) AS count FROM services ${where}`),
    ]);
    const ids = idRows.map((r) => r.id);
    const rows = await servicesRepository.findByIds(db, ids);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const items = ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [row] : [];
    });
    return { items, total: Number(countRows[0]?.count ?? 0) };
  },
};
