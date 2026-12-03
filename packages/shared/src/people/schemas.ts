import { z } from 'zod';
import { IncidentRole } from '../incidents/enums.js';

/** Roles a caller may ask for. `COMMANDER` is in none of the request enums: it moves only by hand-off (PE-R8). */
const joinRole = z.enum([IncidentRole.RESPONDER, IncidentRole.OBSERVER]);
const assignableRole = z.enum([IncidentRole.COMMS_LEAD, IncidentRole.RESPONDER, IncidentRole.OBSERVER]);

/** `POST /participants/me` (UC-1). */
export const joinParticipantSchema = z.object({ role: joinRole });
export type JoinParticipantInput = z.infer<typeof joinParticipantSchema>;

/** `POST /participants` (UC-2). */
export const addParticipantSchema = z.object({ userId: z.string().uuid(), role: assignableRole });
export type AddParticipantInput = z.infer<typeof addParticipantSchema>;

/** `PATCH /participants/:userId` (UC-3, UC-4). */
export const changeParticipantRoleSchema = z.object({ role: assignableRole });
export type ChangeParticipantRoleInput = z.infer<typeof changeParticipantRoleSchema>;

/** `POST /commander` (UC-7). `formerCommanderRole` defaults to `RESPONDER` (OQ-2). */
export const handoffCommanderSchema = z.object({
  userId: z.string().uuid(),
  formerCommanderRole: assignableRole.default(IncidentRole.RESPONDER),
});
export type HandoffCommanderInput = z.infer<typeof handoffCommanderSchema>;

/** Path params: `:incidentId` and (for per-user routes) `:userId` must be UUIDs. */
export const participantParamsSchema = z.object({
  incidentId: z.string().uuid(),
  userId: z.string().uuid().optional(),
});
export type ParticipantParams = z.infer<typeof participantParamsSchema>;

/** The `ParticipantView` shape as a schema (the web app can validate responses with it). */
export const participantViewSchema = z.object({
  userId: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  isActive: z.boolean(),
  role: z.nativeEnum(IncidentRole),
  joinedAt: z.string(),
  roleSince: z.string(),
  addedBy: z.object({ id: z.string().uuid(), name: z.string() }),
});
