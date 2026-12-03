import type { IncidentRole } from '@im/shared';
import type { Db } from '../../common/db';
import type { ParticipantState } from './people.domain';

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
};
