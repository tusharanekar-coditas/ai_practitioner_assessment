import type { UserSummary } from '../auth/types.js';
import type { IncidentRole, IncidentStatus, Severity } from './enums.js';

/** Reference to a catalog service on an incident. `isActive: false` means archived (shown with a tag). */
export interface ServiceRef {
  id: string;
  name: string;
  isActive: boolean;
}

export interface ServiceDetail extends ServiceRef {
  description: string | null;
  owningTeam: string;
  /** ISO 8601 UTC, or null while active. */
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** List item (spec section 5.6). All timestamps are ISO 8601 UTC strings. */
export interface IncidentSummary {
  id: string;
  /** Readable number, e.g. `INC-0042`. */
  number: string;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  /** True for `INVESTIGATING`, `IDENTIFIED`, `MONITORING` (OQ-2). */
  isActive: boolean;
  services: ServiceRef[];
  commander: UserSummary;
  createdAt: string;
  resolvedAt: string | null;
  closedAt: string | null;
}

/** What the caller may do on this incident. Hints for the UI; the server checks again. */
export interface IncidentViewer {
  role: IncidentRole | null;
  canChangeSeverity: boolean;
  canChangeStatus: boolean;
  canEdit: boolean;
  allowedNextStatuses: IncidentStatus[];
}

export interface IncidentDetail extends IncidentSummary {
  summary: string;
  declaredBy: UserSummary;
  updatedAt: string;
  viewer: IncidentViewer;
}

/** Dashboard counts (UC-8). */
export interface IncidentStats {
  active: Record<Severity, number> & { total: number };
  resolvedAwaitingClose: number;
}
