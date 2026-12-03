import type { z } from 'zod';
import type { serviceSnapshotSchema, userRefSchema } from './details.js';
import type { TimelineEntryType } from './enums.js';

/** `{ id, name }` snapshot of a person (C4). */
export type UserRef = z.infer<typeof userRefSchema>;
/** `{ id, name }` snapshot of a catalog service (C4). */
export type ServiceSnapshot = z.infer<typeof serviceSnapshotSchema>;

/** One timeline row as the API returns it (timeline-postmortem spec section 7.2). Times are ISO 8601 UTC. */
export interface TimelineEntryView {
  id: string;
  incidentId: string;
  type: TimelineEntryType;
  /** `null` for system entries (shown as "System"). */
  actor: UserRef | null;
  occurredAt: string;
  recordedAt: string;
  /** `NOTE` whose `occurredAt` differs from `recordedAt`. Always false for auto entries. */
  isBackfilled: boolean;
  /** Note text. `null` for every other type. */
  body: string | null;
  /** Shape depends on `type` (see `timelineDetailsSchemas`). */
  details: Record<string, unknown>;
  editedAt: string | null;
  revisionCount: number;
}
