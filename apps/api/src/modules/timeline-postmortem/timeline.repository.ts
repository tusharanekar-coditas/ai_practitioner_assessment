import type { TimelineEntryType } from '@im/shared';
import type { Prisma, TimelineEntry } from '@prisma/client';
import type { Db } from '../../common/db';

export interface NewTimelineRow {
  incidentId: string;
  type: TimelineEntryType;
  actorId: string | null;
  occurredAt: Date;
  recordedAt: Date;
  details: Prisma.InputJsonValue;
}

export interface TimelineListOptions {
  order: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

/**
 * Prisma queries for `TimelineEntry` (no business rules). Insert and read only: nothing here updates or deletes a row
 * (TP-R3, append-only). Every function takes the client (`prisma` or a transaction) first.
 */
export const timelineRepository = {
  insert(db: Db, row: NewTimelineRow): Promise<TimelineEntry> {
    return db.timelineEntry.create({ data: row });
  },

  /** One page in TP-R9 order: `occurredAt`, then `recordedAt`, then `seq` (the tie-breaker). `desc` reverses all three. */
  async listByIncident(
    db: Db,
    incidentId: string,
    { order, page, pageSize }: TimelineListOptions,
  ): Promise<{ rows: TimelineEntry[]; total: number }> {
    const where = { incidentId };
    const [rows, total] = await Promise.all([
      db.timelineEntry.findMany({
        where,
        orderBy: [{ occurredAt: order }, { recordedAt: order }, { seq: order }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      db.timelineEntry.count({ where }),
    ]);
    return { rows, total };
  },
};
