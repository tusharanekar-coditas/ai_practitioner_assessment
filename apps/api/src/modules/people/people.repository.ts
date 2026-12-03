import type { IncidentRole, ParticipantView } from '@im/shared';
import type { Prisma } from '@prisma/client';
import type { Db } from '../../common/db';
import type { ParticipantState } from './people.domain';

const viewSelect = {
  userId: true,
  role: true,
  createdAt: true,
  roleSince: true,
  user: { select: { name: true, email: true, isActive: true } },
  addedBy: { select: { id: true, name: true } },
} as const;

type ViewRow = Prisma.ParticipantGetPayload<{ select: typeof viewSelect }>;

/** Row to the public `ParticipantView` (spec section 4.3). Timestamps become ISO 8601 UTC strings. */
export function toParticipantView(row: ViewRow): ParticipantView {
  return {
    userId: row.userId,
    name: row.user.name,
    email: row.user.email,
    isActive: row.user.isActive,
    role: row.role,
    joinedAt: row.createdAt.toISOString(),
    roleSince: row.roleSince.toISOString(),
    addedBy: { id: row.addedBy.id, name: row.addedBy.name },
  };
}

/**
 * Prisma queries for `Participant` (no business rules). Every function takes the client (`prisma` or a transaction)
 * first, like `tx` in CONTEXT.md section 10 C3. Early part of `people`; the people build adds the write queries.
 */
export const peopleRepository = {
  /** Every current participant of the incident with their account state: the input of the domain rules. */
  async loadState(db: Db, incidentId: string): Promise<ParticipantState[]> {
    const rows = await db.participant.findMany({
      where: { incidentId },
      select: { userId: true, role: true, user: { select: { isActive: true } } },
    });
    return rows.map((r) => ({ userId: r.userId, role: r.role, isActive: r.user.isActive }));
  },

  /** The role of one user on one incident, or `null` when they are not a participant. */
  async findRole(db: Db, incidentId: string, userId: string): Promise<IncidentRole | null> {
    const row = await db.participant.findUnique({
      where: { incidentId_userId: { incidentId, userId } },
      select: { role: true },
    });
    return row?.role ?? null;
  },

  async insert(
    db: Db,
    data: { incidentId: string; userId: string; role: IncidentRole; addedById: string },
  ): Promise<void> {
    await db.participant.create({ data });
  },

  /** The COMMANDER of each given incident with their summary (deactivated users included), one query. */
  findCommanders(
    db: Db,
    incidentIds: string[],
  ): Promise<{ incidentId: string; user: { id: string; name: string; email: string } }[]> {
    return db.participant.findMany({
      where: { incidentId: { in: incidentIds }, role: 'COMMANDER' },
      select: { incidentId: true, user: { select: { id: true, name: true, email: true } } },
    });
  },

  /** Open (not `CLOSED`) incidents where the user is `COMMANDER`, oldest number first. */
  async listOpenCommandedBy(db: Db, userId: string): Promise<{ id: string; seq: number }[]> {
    const rows = await db.participant.findMany({
      where: { userId, role: 'COMMANDER', incident: { status: { not: 'CLOSED' } } },
      select: { incident: { select: { id: true, seq: true } } },
      orderBy: { incident: { seq: 'asc' } },
    });
    return rows.map((r) => r.incident);
  },

  /** Inserts a participant at `now` (joined and role-since share the instant of the change). */
  async create(
    db: Db,
    data: { incidentId: string; userId: string; role: IncidentRole; addedById: string; now: Date },
  ): Promise<void> {
    const { now, ...rest } = data;
    await db.participant.create({ data: { ...rest, createdAt: now, roleSince: now } });
  },

  /** Sets a new role and stamps `roleSince` with the instant of the change. */
  async setRole(db: Db, incidentId: string, userId: string, role: IncidentRole, now: Date): Promise<void> {
    await db.participant.update({
      where: { incidentId_userId: { incidentId, userId } },
      data: { role, roleSince: now },
    });
  },

  /** Deletes the participant row (leave, remove). The timeline keeps the history (spec P12). */
  async delete(db: Db, incidentId: string, userId: string): Promise<void> {
    await db.participant.delete({ where: { incidentId_userId: { incidentId, userId } } });
  },

  /** One participant as a view, or `null`. */
  async findView(db: Db, incidentId: string, userId: string): Promise<ParticipantView | null> {
    const row = await db.participant.findUnique({
      where: { incidentId_userId: { incidentId, userId } },
      select: viewSelect,
    });
    return row ? toParticipantView(row) : null;
  },

  /** One page of participant views in display order (P6): role (enum order), oldest roleSince, id. */
  async listViews(
    db: Db,
    incidentId: string,
    page: { page: number; pageSize: number },
  ): Promise<{ items: ParticipantView[]; total: number }> {
    const [rows, total] = await Promise.all([
      db.participant.findMany({
        where: { incidentId },
        select: viewSelect,
        orderBy: [{ role: 'asc' }, { roleSince: 'asc' }, { id: 'asc' }],
        skip: (page.page - 1) * page.pageSize,
        take: page.pageSize,
      }),
      db.participant.count({ where: { incidentId } }),
    ]);
    return { items: rows.map(toParticipantView), total };
  },
};
