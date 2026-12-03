import type { TimelineEntryView, UserRef } from '@im/shared';
import type { TimelineEntry } from '@prisma/client';

/**
 * Maps a `timeline_entries` row to the API shape (timeline-postmortem spec section 7.2). `isBackfilled` is derived:
 * a `NOTE` whose "happened at" differs from the time it was written. `revisionCount` is 0 until notes can be edited.
 */
export function toTimelineEntryView(row: TimelineEntry, actor: UserRef | null): TimelineEntryView {
  return {
    id: row.id,
    incidentId: row.incidentId,
    type: row.type,
    actor,
    occurredAt: row.occurredAt.toISOString(),
    recordedAt: row.recordedAt.toISOString(),
    isBackfilled: row.type === 'NOTE' && row.occurredAt.getTime() !== row.recordedAt.getTime(),
    body: row.body,
    details: (row.details ?? {}) as Record<string, unknown>,
    editedAt: row.editedAt?.toISOString() ?? null,
    revisionCount: 0,
  };
}
