import { IncidentRole, IncidentStatus, ROLE_LABELS, STATUS_LABELS } from '../incidents/enums.js';
import type { TimelineDetailsOf } from './details.js';
import type { TimelineEntryType } from './enums.js';
import type { TimelineEntryView } from './types.js';

type Entry = Pick<TimelineEntryView, 'type' | 'details'> & Partial<Pick<TimelineEntryView, 'body'>>;

/** Reads a value as text. Anything that is not a non-empty string or number becomes `fallback` (never "undefined"). */
function text(value: unknown, fallback = '?'): string {
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number') return String(value);
  return fallback;
}

const nameOf = (ref: unknown): string =>
  typeof ref === 'object' && ref !== null
    ? text((ref as { name?: unknown }).name, 'Unknown user')
    : 'Unknown user';

const statusLabel = (s: unknown): string =>
  typeof s === 'string' && s in IncidentStatus ? STATUS_LABELS[s as IncidentStatus] : text(s);

const roleLabel = (r: unknown): string =>
  typeof r === 'string' && r in IncidentRole ? ROLE_LABELS[r as IncidentRole] : text(r);

const typeLabel = (t: unknown): string =>
  text(typeof t === 'string' ? t.toLowerCase().replace(/_/g, ' ') : t, 'item');

const names = (list: unknown): string =>
  Array.isArray(list) && list.length > 0 ? list.map(nameOf).join(', ') : 'none';

function change(c: unknown): { from: unknown; to: unknown } | null {
  if (typeof c !== 'object' || c === null) return null;
  const { from, to } = c as { from?: unknown; to?: unknown };
  return { from, to };
}

function withNote(sentence: string, note: unknown): string {
  return typeof note === 'string' && note.length > 0 ? `${sentence}. Note: ${note}` : sentence;
}

/**
 * One-line text for a timeline entry (timeline-postmortem spec section 9.1). Used by the UI, the postmortem
 * snapshot and the export, so all three read the same. Never empty and never contains "undefined".
 * Service and people names come from the snapshots stored in `details`.
 */
export function formatTimelineEntry(entry: Entry): string {
  const type = entry.type as TimelineEntryType;
  const d = (entry.details ?? {}) as Record<string, unknown>;

  switch (type) {
    case 'INCIDENT_DECLARED': {
      const x = d as Partial<TimelineDetailsOf<'INCIDENT_DECLARED'>>;
      return `Incident declared as ${text(x.severity)}: ${text(x.title, 'Untitled')}. Services: ${names(x.services)}. Commander: ${nameOf(x.commander)}`;
    }
    case 'SEVERITY_CHANGED':
      return withNote(`Severity changed from ${text(d.from)} to ${text(d.to)}`, d.note);
    case 'STATUS_CHANGED': {
      const base = `Status changed from ${statusLabel(d.from)} to ${statusLabel(d.to)}`;
      return withNote(d.isRegression === true ? `${base} (regression)` : base, d.note);
    }
    case 'SERVICES_CHANGED':
      return `Affected services changed. Added: ${names(d.added)}. Removed: ${names(d.removed)}`;
    case 'INCIDENT_DETAILS_CHANGED': {
      const changes = (d.changes ?? {}) as Record<string, unknown>;
      const parts: string[] = [];
      const title = change(changes.title);
      if (title) parts.push(`Title changed from "${text(title.from)}" to "${text(title.to)}"`);
      if (change(changes.summary)) parts.push('Summary edited');
      return parts.length > 0 ? parts.join('. ') : 'Incident details changed';
    }
    case 'PARTICIPANT_JOINED':
      return `${nameOf(d.user)} joined as ${roleLabel(d.role)}`;
    case 'PARTICIPANT_ADDED':
      return `${nameOf(d.user)} was added as ${roleLabel(d.role)}`;
    case 'PARTICIPANT_ROLE_CHANGED':
      return `${nameOf(d.user)} changed role from ${roleLabel(d.from)} to ${roleLabel(d.to)}`;
    case 'PARTICIPANT_LEFT':
      return `${nameOf(d.user)} left the incident (${roleLabel(d.role)})`;
    case 'PARTICIPANT_REMOVED':
      return `${nameOf(d.user)} was removed from the incident (${roleLabel(d.role)})`;
    case 'COMMANDER_CHANGED':
      return `Incident Commander changed from ${nameOf(d.from)} to ${nameOf(d.to)}. ${nameOf(d.from)} is now ${roleLabel(d.formerCommanderRole)}`;
    case 'ACTION_CREATED': {
      const due = typeof d.dueDate === 'string' ? `, due ${d.dueDate}` : '';
      return `Action created: "${text(d.title)}" (${typeLabel(d.type)}), owner ${nameOf(d.owner)}${due}`;
    }
    case 'ACTION_UPDATED': {
      const changes = (d.changes ?? {}) as Record<string, unknown>;
      const parts: string[] = [];
      const status = change(changes.status);
      if (status) parts.push(`status ${typeLabel(status.from)} to ${typeLabel(status.to)}`);
      const owner = change(changes.owner);
      if (owner) parts.push(`owner ${nameOf(owner.from)} to ${nameOf(owner.to)}`);
      const due = change(changes.dueDate);
      if (due) parts.push(`due date ${text(due.from, 'none')} to ${text(due.to, 'none')}`);
      const title = change(changes.title);
      if (title) parts.push(`title "${text(title.from)}" to "${text(title.to)}"`);
      if (changes.description) parts.push('description edited');
      return `Action "${text(d.title)}" updated${parts.length > 0 ? `: ${parts.join('; ')}` : ''}`;
    }
    case 'STAKEHOLDER_UPDATE_POSTED':
      return `Stakeholder update posted (${statusLabel(d.status)}, ${text(d.severity)}): ${text(d.message, '(no message)')}`;
    case 'NOTE':
      return text(entry.body, 'Note');
    case 'POSTMORTEM_CREATED':
      return 'Postmortem created';
    case 'POSTMORTEM_STATUS_CHANGED':
      return `Postmortem moved from ${typeLabel(d.from)} to ${typeLabel(d.to)}`;
    default:
      return text(typeLabel(type), 'Timeline entry');
  }
}
