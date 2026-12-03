import type { IncidentRole } from '@im/shared';
import type { Db } from '../../common/db';

/**
 * Prisma queries for `Participant` (no business rules). Every function takes the client (`prisma` or a transaction)
 * first, like `tx` in CONTEXT.md section 10 C3. Early part of `people`; the people build adds the write queries.
 */
export const participantsRepository = {
  /** The role of one user on one incident, or `null` when they are not a participant. */
  async findRole(db: Db, incidentId: string, userId: string): Promise<IncidentRole | null> {
    const row = await db.participant.findUnique({
      where: { incidentId_userId: { incidentId, userId } },
      select: { role: true },
    });
    return row?.role ?? null;
  },

  async insert(db: Db, data: { incidentId: string; userId: string; role: IncidentRole }): Promise<void> {
    await db.participant.create({ data });
  },

  /** The `COMMANDER` rows of the given incidents, one query. */
  findCommanders(db: Db, incidentIds: string[]): Promise<{ incidentId: string; userId: string }[]> {
    return db.participant.findMany({
      where: { incidentId: { in: incidentIds }, role: 'COMMANDER' },
      select: { incidentId: true, userId: true },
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
