/** Error codes owned by the `incidents` module (spec section 8.1). Standard codes live in `ErrorCode`. */
export const IncidentErrorCode = {
  /** 400. Unknown or archived service on declare or add. `details.serviceIds` lists the bad IDs. */
  INVALID_SERVICE: 'INVALID_SERVICE',
  /** 409. Any change to a `CLOSED` incident (IN-R11). */
  INCIDENT_CLOSED: 'INCIDENT_CLOSED',
  /** 409. Status rule broken (IN-R6). `details: { from, to, allowed }`. Reused by other state machines. */
  INVALID_TRANSITION: 'INVALID_TRANSITION',
  /** 409. Close gate refused (IN-R7). `details: { severity, postmortemStatus }`. */
  POSTMORTEM_REQUIRED: 'POSTMORTEM_REQUIRED',
  /** 409. Duplicate catalog name, ignoring case (IN-R17). */
  SERVICE_NAME_TAKEN: 'SERVICE_NAME_TAKEN',
} as const;
export type IncidentErrorCode = (typeof IncidentErrorCode)[keyof typeof IncidentErrorCode];
