/** Incident severity (CONTEXT.md section 6.2). */
export const Severity = {
  SEV1: 'SEV1',
  SEV2: 'SEV2',
  SEV3: 'SEV3',
  SEV4: 'SEV4',
} as const;
export type Severity = (typeof Severity)[keyof typeof Severity];

/** Incident lifecycle status (CONTEXT.md section 6.2). `CLOSED` is final. */
export const IncidentStatus = {
  INVESTIGATING: 'INVESTIGATING',
  IDENTIFIED: 'IDENTIFIED',
  MONITORING: 'MONITORING',
  RESOLVED: 'RESOLVED',
  CLOSED: 'CLOSED',
} as const;
export type IncidentStatus = (typeof IncidentStatus)[keyof typeof IncidentStatus];

/** A user's role on one incident (CONTEXT.md section 6.2). Owned by `people`; defined here because `incidents` is built first. */
export const IncidentRole = {
  COMMANDER: 'COMMANDER',
  COMMS_LEAD: 'COMMS_LEAD',
  RESPONDER: 'RESPONDER',
  OBSERVER: 'OBSERVER',
} as const;
export type IncidentRole = (typeof IncidentRole)[keyof typeof IncidentRole];

/** Lifecycle order, first to last. */
export const STATUS_ORDER: readonly IncidentStatus[] = [
  IncidentStatus.INVESTIGATING,
  IncidentStatus.IDENTIFIED,
  IncidentStatus.MONITORING,
  IncidentStatus.RESOLVED,
  IncidentStatus.CLOSED,
];

/** Active incidents (contract C2, OQ-2): customers may still be affected. `RESOLVED` is open but not active. */
export const ACTIVE_STATUSES: readonly IncidentStatus[] = [
  IncidentStatus.INVESTIGATING,
  IncidentStatus.IDENTIFIED,
  IncidentStatus.MONITORING,
];

/** Display text of each status (badges, timeline text). */
export const STATUS_LABELS: Record<IncidentStatus, string> = {
  INVESTIGATING: 'Investigating',
  IDENTIFIED: 'Identified',
  MONITORING: 'Monitoring',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};

/** Display text of each incident role. */
export const ROLE_LABELS: Record<IncidentRole, string> = {
  COMMANDER: 'Incident Commander',
  COMMS_LEAD: 'Comms Lead',
  RESPONDER: 'Responder',
  OBSERVER: 'Observer',
};

/** Severity labels and meanings (REQUIREMENTS.md section 4.3). Shown as hints on the declare form. */
export const SEVERITY_META: Record<Severity, { label: string; meaning: string }> = {
  SEV1: { label: 'SEV1 Critical', meaning: 'Critical: full outage or data loss, many customers affected' },
  SEV2: { label: 'SEV2 Major', meaning: 'Major: core feature degraded, significant customer impact' },
  SEV3: { label: 'SEV3 Minor', meaning: 'Minor: partial degradation, workaround exists' },
  SEV4: { label: 'SEV4 Low', meaning: 'Low: cosmetic or internal-only impact' },
};
