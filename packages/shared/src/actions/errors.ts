/**
 * Error codes added by the `actions` module (spec section 8.1). `INCIDENT_CLOSED` and `INVALID_TRANSITION` belong to
 * `incidents` (`IncidentErrorCode`), `FORBIDDEN` and `NOT_FOUND` to `ErrorCode`.
 */
export const ActionErrorCode = {
  /** 400. The owner does not exist or is deactivated (AC-R3). `details.ownerId`. */
  INVALID_OWNER: 'INVALID_OWNER',
} as const;
export type ActionErrorCode = (typeof ActionErrorCode)[keyof typeof ActionErrorCode];
