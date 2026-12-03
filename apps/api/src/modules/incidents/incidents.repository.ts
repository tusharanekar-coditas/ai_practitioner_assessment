import type { IncidentStatus, Severity } from '@im/shared';
import type { Incident } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { Db, Tx } from '../../common/db';
import type { IncidentRow } from './incidents.mapper';

const withServices = { services: { include: { service: true } } } satisfies Prisma.IncidentInclude;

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

  async exists(db: Db, id: string): Promise<boolean> {
    return (await db.incident.count({ where: { id } })) > 0;
  },
};
