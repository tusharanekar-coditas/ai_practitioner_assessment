import type { IncidentRole } from '../incidents/enums.js';

/** A participant as every logged-in user sees them (spec section 4.3). Timestamps are ISO 8601 UTC. */
export interface ParticipantView {
  userId: string;
  name: string;
  email: string;
  /** `false` for a deactivated user, whose row stays (P9). */
  isActive: boolean;
  role: IncidentRole;
  /** When the user joined (`createdAt` of the row). */
  joinedAt: string;
  /** When `role` was last set. */
  roleSince: string;
  addedBy: { id: string; name: string };
}

/** Result of `POST /incidents/:incidentId/commander` (UC-7). */
export interface HandoffResult {
  commander: ParticipantView;
  formerCommander: ParticipantView;
}
