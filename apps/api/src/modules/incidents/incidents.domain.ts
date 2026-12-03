// Pure incident rules (plan section 3.3, CONTEXT.md section 3.1 "domain"). No I/O, so they are easy to unit test (NFR-5).
import type { IncidentRole, IncidentStatus, IncidentViewer } from '@im/shared';
import { allowedNextStatuses } from '@im/shared';

export type StatusTransitionResult =
  | { ok: true; isRegression: boolean }
  | { ok: false; code: 'INCIDENT_CLOSED' | 'INVALID_TRANSITION'; allowed: IncidentStatus[] };

/** The two allowed moves backwards (IN-R6). */
const REGRESSIONS: readonly (readonly [IncidentStatus, IncidentStatus])[] = [
  ['MONITORING', 'IDENTIFIED'],
  ['RESOLVED', 'MONITORING'],
];

/**
 * Status lifecycle (IN-R6): forward exactly one step; back one step only `MONITORING` to `IDENTIFIED` and
 * `RESOLVED` to `MONITORING`; nothing leaves `CLOSED`. Same status is not a transition (I4).
 */
export function checkStatusTransition(from: IncidentStatus, to: IncidentStatus): StatusTransitionResult {
  const allowed = allowedNextStatuses(from);
  if (from === 'CLOSED') return { ok: false, code: 'INCIDENT_CLOSED', allowed };
  if (!allowed.includes(to)) return { ok: false, code: 'INVALID_TRANSITION', allowed };
  return { ok: true, isRegression: REGRESSIONS.some(([a, b]) => a === from && b === to) };
}

export interface StatusTimestamps {
  resolvedAt: Date | null;
  closedAt: Date | null;
}

/**
 * New `resolvedAt` / `closedAt` after a status change (IN-R8, OQ-4): entering `RESOLVED` sets `resolvedAt`;
 * leaving it back to `MONITORING` clears it; entering `CLOSED` sets `closedAt`; anything else keeps both.
 */
export function statusTimestamps(
  from: IncidentStatus,
  to: IncidentStatus,
  now: Date,
  current: { resolvedAt: Date | null; closedAt?: Date | null },
): StatusTimestamps {
  let resolvedAt = current.resolvedAt;
  let closedAt = current.closedAt ?? null;
  if (to === 'RESOLVED') resolvedAt = now;
  else if (from === 'RESOLVED' && to === 'MONITORING') resolvedAt = null;
  if (to === 'CLOSED') closedAt = now;
  return { resolvedAt, closedAt };
}

/** Which service IDs are new and which are gone. Order does not matter; both empty means no change (IN-R13). */
export function diffServices(
  currentIds: readonly string[],
  nextIds: readonly string[],
): { added: string[]; removed: string[] } {
  const current = new Set(currentIds);
  const next = new Set(nextIds);
  return {
    added: nextIds.filter((id) => !current.has(id)),
    removed: currentIds.filter((id) => !next.has(id)),
  };
}

export interface IncidentTextFields {
  title: string;
  summary: string;
}

export type DetailChanges = { [K in keyof IncidentTextFields]?: { from: string; to: string } };

/** Only the fields whose trimmed value differs from the current one (IN-R13, OQ-3). Empty result means no-op. */
export function diffDetails(current: IncidentTextFields, input: Partial<IncidentTextFields>): DetailChanges {
  const changes: DetailChanges = {};
  for (const key of ['title', 'summary'] as const) {
    const next = input[key]?.trim();
    if (next !== undefined && next !== current[key].trim()) {
      changes[key] = { from: current[key], to: next };
    }
  }
  return changes;
}

/**
 * The `viewer` block of `IncidentDetail` (spec section 5.6). `CLOSED` is read-only for everyone (IN-R11).
 * IC changes severity and status and edits (IN-R4, IN-R9); a Responder only edits; others change nothing.
 * Admins get nothing extra (OQ-7).
 */
export function viewerPermissions(role: IncidentRole | null, status: IncidentStatus): IncidentViewer {
  const none: IncidentViewer = {
    role,
    canChangeSeverity: false,
    canChangeStatus: false,
    canEdit: false,
    allowedNextStatuses: [],
  };
  if (status === 'CLOSED') return none;
  if (role === 'COMMANDER') {
    return {
      role,
      canChangeSeverity: true,
      canChangeStatus: true,
      canEdit: true,
      allowedNextStatuses: allowedNextStatuses(status),
    };
  }
  if (role === 'RESPONDER') return { ...none, canEdit: true };
  return none;
}
