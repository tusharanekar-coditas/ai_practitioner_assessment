import { z } from 'zod';
import { ActionStatus, ActionType } from '../actions/enums.js';
import { IncidentRole, IncidentStatus, Severity } from '../incidents/enums.js';
import { NOTE_MAX } from '../incidents/schemas.js';
import { PostmortemStatus } from '../postmortem/enums.js';
import type { TimelineEntryType } from './enums.js';

/** `{ id, name }` snapshot of a person at the time of the event, so old entries read right after a rename. */
export const userRefSchema = z.object({ id: z.string().uuid(), name: z.string() }).strict();
/** `{ id, name }` snapshot of a catalog service (named `ServiceSnapshot` because `ServiceRef` is the incident view type). */
export const serviceSnapshotSchema = z.object({ id: z.string().uuid(), name: z.string() }).strict();

const severity = z.nativeEnum(Severity);
const status = z.nativeEnum(IncidentStatus);
const role = z.nativeEnum(IncidentRole);
const note = z.string().min(1).max(NOTE_MAX);
const from = <T extends z.ZodTypeAny>(t: T) => z.object({ from: t, to: t }).strict();

const participantEvent = z.object({ user: userRefSchema, role }).strict();

/** `details` shape of every entry type (timeline-postmortem spec section 4.1). Validated on write. */
export const timelineDetailsSchemas = {
  INCIDENT_DECLARED: z
    .object({
      title: z.string(),
      severity,
      status,
      summary: z.string(),
      services: z.array(serviceSnapshotSchema),
      commander: userRefSchema,
    })
    .strict(),
  SEVERITY_CHANGED: z.object({ from: severity, to: severity, note: note.optional() }).strict(),
  STATUS_CHANGED: z
    .object({ from: status, to: status, isRegression: z.boolean(), note: note.optional() })
    .strict(),
  SERVICES_CHANGED: z
    .object({ added: z.array(serviceSnapshotSchema), removed: z.array(serviceSnapshotSchema) })
    .strict(),
  INCIDENT_DETAILS_CHANGED: z
    .object({
      changes: z
        .object({
          title: from(z.string()).optional(),
          summary: from(z.string()).optional(),
        })
        .strict(),
    })
    .strict(),
  PARTICIPANT_JOINED: participantEvent,
  PARTICIPANT_ADDED: participantEvent,
  PARTICIPANT_ROLE_CHANGED: z.object({ user: userRefSchema, from: role, to: role }).strict(),
  PARTICIPANT_LEFT: participantEvent,
  PARTICIPANT_REMOVED: participantEvent,
  COMMANDER_CHANGED: z.object({ from: userRefSchema, to: userRefSchema, formerCommanderRole: role }).strict(),
  ACTION_CREATED: z
    .object({
      actionItemId: z.string(),
      title: z.string(),
      type: z.nativeEnum(ActionType),
      owner: userRefSchema,
      dueDate: z.string().nullable(),
      postmortemId: z.string().nullable(),
    })
    .strict(),
  ACTION_UPDATED: z
    .object({
      actionItemId: z.string(),
      title: z.string(),
      changes: z
        .object({
          status: from(z.nativeEnum(ActionStatus)).optional(),
          owner: from(userRefSchema).optional(),
          dueDate: from(z.string().nullable()).optional(),
          title: from(z.string()).optional(),
          /** The text itself is never copied into the timeline. */
          description: z
            .object({ changed: z.literal(true) })
            .strict()
            .optional(),
        })
        .strict(),
    })
    .strict(),
  STAKEHOLDER_UPDATE_POSTED: z
    .object({ stakeholderUpdateId: z.string(), message: z.string(), status, severity })
    .strict(),
  NOTE: z.object({}).strict(),
  POSTMORTEM_CREATED: z.object({ postmortemId: z.string() }).strict(),
  POSTMORTEM_STATUS_CHANGED: z
    .object({
      postmortemId: z.string(),
      from: z.nativeEnum(PostmortemStatus),
      to: z.nativeEnum(PostmortemStatus),
    })
    .strict(),
} satisfies Record<TimelineEntryType, z.ZodTypeAny>;

/** `details` type of one entry type, e.g. `TimelineDetailsOf<'SEVERITY_CHANGED'>`. */
export type TimelineDetailsOf<T extends TimelineEntryType> = z.infer<(typeof timelineDetailsSchemas)[T]>;

/** `{ type, details }` as a discriminated union on `type`: `details` is typed by `type`. */
export const timelineEntryInputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('INCIDENT_DECLARED'), details: timelineDetailsSchemas.INCIDENT_DECLARED }),
  z.object({ type: z.literal('SEVERITY_CHANGED'), details: timelineDetailsSchemas.SEVERITY_CHANGED }),
  z.object({ type: z.literal('STATUS_CHANGED'), details: timelineDetailsSchemas.STATUS_CHANGED }),
  z.object({ type: z.literal('SERVICES_CHANGED'), details: timelineDetailsSchemas.SERVICES_CHANGED }),
  z.object({
    type: z.literal('INCIDENT_DETAILS_CHANGED'),
    details: timelineDetailsSchemas.INCIDENT_DETAILS_CHANGED,
  }),
  z.object({ type: z.literal('PARTICIPANT_JOINED'), details: timelineDetailsSchemas.PARTICIPANT_JOINED }),
  z.object({ type: z.literal('PARTICIPANT_ADDED'), details: timelineDetailsSchemas.PARTICIPANT_ADDED }),
  z.object({
    type: z.literal('PARTICIPANT_ROLE_CHANGED'),
    details: timelineDetailsSchemas.PARTICIPANT_ROLE_CHANGED,
  }),
  z.object({ type: z.literal('PARTICIPANT_LEFT'), details: timelineDetailsSchemas.PARTICIPANT_LEFT }),
  z.object({ type: z.literal('PARTICIPANT_REMOVED'), details: timelineDetailsSchemas.PARTICIPANT_REMOVED }),
  z.object({ type: z.literal('COMMANDER_CHANGED'), details: timelineDetailsSchemas.COMMANDER_CHANGED }),
  z.object({ type: z.literal('ACTION_CREATED'), details: timelineDetailsSchemas.ACTION_CREATED }),
  z.object({ type: z.literal('ACTION_UPDATED'), details: timelineDetailsSchemas.ACTION_UPDATED }),
  z.object({
    type: z.literal('STAKEHOLDER_UPDATE_POSTED'),
    details: timelineDetailsSchemas.STAKEHOLDER_UPDATE_POSTED,
  }),
  z.object({ type: z.literal('NOTE'), details: timelineDetailsSchemas.NOTE }),
  z.object({ type: z.literal('POSTMORTEM_CREATED'), details: timelineDetailsSchemas.POSTMORTEM_CREATED }),
  z.object({
    type: z.literal('POSTMORTEM_STATUS_CHANGED'),
    details: timelineDetailsSchemas.POSTMORTEM_STATUS_CHANGED,
  }),
]);

export type TimelineEntryInput = z.infer<typeof timelineEntryInputSchema>;

/** Union of every `details` shape. */
export type TimelineDetails = TimelineDetailsOf<TimelineEntryType>;

/**
 * Checks `details` against the schema of `type`. Returns the parsed value or throws a `ZodError`.
 * `timelineService.record` uses it so a wrong shape is a programming error, never stored.
 */
export function parseTimelineDetails<T extends TimelineEntryType>(
  type: T,
  details: unknown,
): TimelineDetailsOf<T> {
  return timelineDetailsSchemas[type].parse(details) as TimelineDetailsOf<T>;
}
