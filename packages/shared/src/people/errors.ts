/** Error codes owned by the `people` module (spec section 7.2). `INCIDENT_CLOSED` belongs to `incidents`. */
export const PeopleErrorCode = {
  /** 404. The target (or the caller, for leave and self role change) is not a participant. */
  PARTICIPANT_NOT_FOUND: 'PARTICIPANT_NOT_FOUND',
  /** 409. Join or add for a user who already has a role on the incident. */
  ALREADY_PARTICIPANT: 'ALREADY_PARTICIPANT',
  /** 409. An incident has at most one Comms Lead (PE-R2). */
  COMMS_LEAD_TAKEN: 'COMMS_LEAD_TAKEN',
  /** 409. The IC cannot leave, be removed or change role; they hand off first (PE-R8). */
  COMMANDER_MUST_HAND_OFF: 'COMMANDER_MUST_HAND_OFF',
  /** 409. Hand-off target is already the IC. */
  ALREADY_COMMANDER: 'ALREADY_COMMANDER',
  /** 409. Deactivated users cannot be added, given a role or made IC (PE-R11). Same code as `AuthErrorCode`. */
  USER_INACTIVE: 'USER_INACTIVE',
  /** 409. A DB constraint fired under a concurrent change (PE-R14). Safe to retry. */
  CONCURRENT_UPDATE: 'CONCURRENT_UPDATE',
} as const;
export type PeopleErrorCode = (typeof PeopleErrorCode)[keyof typeof PeopleErrorCode];
