import type { Paginated, TimelineEntryInput, TimelineEntryView, UserRef } from '@im/shared';
import { parseTimelineDetails } from '@im/shared';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { Clock } from '../../common/clock';
import type { Tx } from '../../common/db';
import { pendingEventsFor } from '../../common/db';
import type { UserService } from '../auth/users.service';
import { timelineRepository as repo } from './timeline.repository';
import { toTimelineEntryView } from './timeline.views';

/** What a module passes to `record`: `details` is typed by `type` (discriminated union). */
export type RecordTimelineInput = Exclude<TimelineEntryInput, { type: 'NOTE' }> & {
  incidentId: string;
  /** The user who caused the entry; `null` only for system entries (shown as "System"). */
  actorId: string | null;
  /** When the event happened. Default: now (from the injected clock). */
  occurredAt?: Date;
};

export interface TimelineListQuery {
  order: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

/** Early part of `timelineService` (CONTEXT.md section 10 C3). The `timeline-postmortem` build adds notes and filters. */
export interface TimelineService {
  /**
   * Writes one auto entry inside the caller's transaction (TL-1, TP-R1). Insert only: no status or role checks (TP-R2).
   * `NOTE` is refused and `details` must match the schema of `type`; both are programming errors (500, never a
   * user-facing code). Queues `timeline.entry-created` on the transaction's after-commit queue itself, so callers
   * do nothing extra. `tx` must come from `TransactionRunner.run` (that is where the queue lives).
   */
  record(tx: Tx, input: RecordTimelineInput): Promise<TimelineEntryView>;
  /** One page of an incident's timeline in TP-R9 order. The caller checks that the incident exists. */
  list(incidentId: string, query: TimelineListQuery): Promise<Paginated<TimelineEntryView>>;
}

export interface TimelineServiceDeps {
  prisma: PrismaClient;
  clock: Clock;
  userService: Pick<UserService, 'getSummariesByIds'>;
}

export function createTimelineService(deps: TimelineServiceDeps): TimelineService {
  const { prisma, clock, userService } = deps;

  const toRef = (u: { id: string; name: string } | undefined): UserRef | null =>
    u ? { id: u.id, name: u.name } : null;

  return {
    async record(tx, input) {
      // The type already excludes NOTE; this guards callers that bypass it with a cast.
      if ((input.type as string) === 'NOTE') {
        throw new Error('timelineService.record does not accept NOTE entries; notes have their own endpoint');
      }
      const events = pendingEventsFor(tx);
      if (!events) {
        throw new Error(
          'timelineService.record must run inside TransactionRunner.run (no after-commit queue found)',
        );
      }
      // Wrong details are a programming error: this throws and the caller's transaction rolls back.
      const details = parseTimelineDetails(input.type, input.details);

      const now = clock();
      const row = await repo.insert(tx, {
        incidentId: input.incidentId,
        type: input.type,
        actorId: input.actorId,
        occurredAt: input.occurredAt ?? now,
        recordedAt: now,
        details: details as Prisma.InputJsonValue,
      });
      const actors = await userService.getSummariesByIds(input.actorId ? [input.actorId] : [], { tx });
      const view = toTimelineEntryView(row, input.actorId ? toRef(actors.get(input.actorId)) : null);

      events.queue('timeline.entry-created', {
        incidentId: row.incidentId,
        actorId: row.actorId,
        occurredAt: view.occurredAt,
        entryId: row.id,
        type: row.type,
      });
      return view;
    },

    async list(incidentId, query) {
      const { rows, total } = await repo.listByIncident(prisma, incidentId, query);
      const actors = await userService.getSummariesByIds(rows.flatMap((r) => (r.actorId ? [r.actorId] : [])));
      const items = rows.map((r) => toTimelineEntryView(r, r.actorId ? toRef(actors.get(r.actorId)) : null));
      return { items, total, page: query.page, pageSize: query.pageSize };
    },
  };
}
