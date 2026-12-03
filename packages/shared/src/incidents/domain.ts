// Pure helpers shared by API and web (plan section 3.3). No I/O.
import { ACTIVE_STATUSES, IncidentStatus } from './enums.js';

/** True for `INVESTIGATING`, `IDENTIFIED`, `MONITORING` (contract C2, OQ-2). */
export function isActiveStatus(status: IncidentStatus): boolean {
  return ACTIVE_STATUSES.includes(status);
}

const NEXT: Record<IncidentStatus, readonly IncidentStatus[]> = {
  INVESTIGATING: [IncidentStatus.IDENTIFIED],
  IDENTIFIED: [IncidentStatus.MONITORING],
  MONITORING: [IncidentStatus.RESOLVED, IncidentStatus.IDENTIFIED],
  RESOLVED: [IncidentStatus.CLOSED, IncidentStatus.MONITORING],
  CLOSED: [],
};

/** Statuses an incident may move to from `from` (IN-R6): forward one step, or one step back from MONITORING / RESOLVED. */
export function allowedNextStatuses(from: IncidentStatus): IncidentStatus[] {
  return [...NEXT[from]];
}

/** `42` becomes `INC-0042`. Past 9999 the number just grows (`INC-10000`) (I8). */
export function formatIncidentNumber(seq: number): string {
  return `INC-${String(seq).padStart(4, '0')}`;
}

export type IncidentRef = { kind: 'uuid'; id: string } | { kind: 'number'; seq: number };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMBER_RE = /^inc-(\d{1,12})$/i;
const MAX_SEQ = 2_147_483_647;

/**
 * Reads a path `ref`: a UUID or a readable number (any case, leading zeros optional).
 * Anything else, including `INC-0` and values past the database integer range, gives `null` (spec section 12).
 */
export function parseIncidentRef(ref: string): IncidentRef | null {
  if (UUID_RE.test(ref)) return { kind: 'uuid', id: ref.toLowerCase() };
  const match = NUMBER_RE.exec(ref);
  if (!match) return null;
  const seq = Number(match[1]);
  if (!Number.isSafeInteger(seq) || seq < 1 || seq > MAX_SEQ) return null;
  return { kind: 'number', seq };
}

type TimeInput = Date | string | number;
const ms = (t: TimeInput): number => (t instanceof Date ? t.getTime() : new Date(t).getTime());

/**
 * Incident duration in milliseconds: `createdAt` to `resolvedAt`, or to `now` while unresolved (OQ-4, P8).
 * One helper for the list and the header, so both agree.
 */
export function incidentDuration(createdAt: TimeInput, resolvedAt: TimeInput | null, now: TimeInput): number {
  const end = resolvedAt === null ? ms(now) : ms(resolvedAt);
  return Math.max(0, end - ms(createdAt));
}

/** Compact text for a duration, e.g. `45m`, `2h 5m`, `3d 4h`. Under a minute shows `<1m`. */
export function formatDuration(durationMs: number): string {
  const totalMinutes = Math.floor(durationMs / 60_000);
  if (totalMinutes < 1) return '<1m';
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}
