import type { ActionField, ActionStatus, ActionType, IncidentRole, IncidentStatus } from '@im/shared';
import { allowedNextActionStatuses, canTransition } from '@im/shared';

/**
 * Pure action rules (CONTEXT.md section 3.1, NFR-5): no I/O. Rules are split like in `people.domain.ts`:
 * `authorize*` is the `403`, `check*` the `409` (so the service can keep the check order of AC-R20), `plan*` and
 * `diff*` decide what a change writes.
 */

export type Fail<C extends string, D extends object = object> = { ok: false; code: C } & D;
export type Ok<T extends object = object> = { ok: true } & T;
export type Result<C extends string, T extends object = object> = Ok<T> | Fail<C>;

const fail = <C extends string>(code: C): Fail<C> => ({ ok: false, code });

/** Whoever is asking: their id, their role on the action's incident (`null` if none) and the action's owner. */
export interface WriteActor {
  viewerId: string;
  viewerRole: IncidentRole | null;
  ownerId: string;
}

/** AC-R7, AC-R8: only the current owner or the incident's COMMANDER changes status or details. */
export function authorizeActionWrite(actor: WriteActor): Result<'FORBIDDEN'> {
  return actor.viewerId === actor.ownerId || actor.viewerRole === 'COMMANDER'
    ? { ok: true }
    : fail('FORBIDDEN');
}

/** AC-R9: on a CLOSED incident only the status of a FOLLOW_UP action may change (OQ-5). */
export function checkClosedForStatus(input: {
  incidentStatus: IncidentStatus;
  type: ActionType;
}): Result<'INCIDENT_CLOSED'> {
  return input.incidentStatus === 'CLOSED' && input.type === 'MITIGATION'
    ? fail('INCIDENT_CLOSED')
    : { ok: true };
}

/** AC-R9: no detail edit on a CLOSED incident, for either type. */
export function checkClosedForEdit(input: { incidentStatus: IncidentStatus }): Result<'INCIDENT_CLOSED'> {
  return input.incidentStatus === 'CLOSED' ? fail('INCIDENT_CLOSED') : { ok: true };
}

export type StatusPlan =
  | Ok<{ status: ActionStatus; endedAt: Date | null }>
  | Fail<'NO_CHANGE'>
  | Fail<
      'INVALID_TRANSITION',
      { details: { from: ActionStatus; to: ActionStatus; allowed: ActionStatus[] } }
    >;

/**
 * AC-R6, AC-R11, AC-R14. Same status is `NO_CHANGE` (the service answers `200`, writes nothing). A move outside the
 * table is `INVALID_TRANSITION` with the statuses reachable from `from`. `endedAt` is `now` for DONE and CANCELLED,
 * `null` otherwise (a reopen clears it).
 */
export function planStatusChange(input: { from: ActionStatus; to: ActionStatus; now: Date }): StatusPlan {
  const { from, to, now } = input;
  if (from === to) return fail('NO_CHANGE');
  if (!canTransition(from, to)) {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      details: { from, to, allowed: allowedNextActionStatuses(from) },
    };
  }
  return { ok: true, status: to, endedAt: to === 'DONE' || to === 'CANCELLED' ? now : null };
}

/** Trimmed text, or `null` when empty or absent (plan A13). */
export function normalizeDescription(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

/** The editable fields of an action as stored. `dueDate` is `YYYY-MM-DD`. */
export interface ActionDetails {
  title: string;
  description: string | null;
  ownerId: string;
  dueDate: string | null;
}

/** A `PATCH` body after Zod: every key optional, `undefined` means "leave as is", `null` clears description or due date. */
export interface ActionDetailsInput {
  title?: string;
  description?: string | null;
  ownerId?: string;
  dueDate?: string | null;
}

export interface DetailsDiff {
  /** Changed fields, in the order title, description, ownerId, dueDate. Empty means nothing to write (AC-R11). */
  fields: ActionField[];
  /** Timeline `changes` without `owner`: the service adds `owner { from, to }` with `{ id, name }` snapshots. */
  changes: {
    title?: { from: string; to: string };
    /** The text itself is never copied (spec section 7). */
    description?: { changed: true };
    dueDate?: { from: string | null; to: string | null };
  };
  /** Set when the owner changes, so the service can look up the new owner (AC-R3, A10). */
  ownerChange: { fromId: string; toId: string } | null;
  /** Columns to update. */
  data: { title?: string; description?: string | null; ownerId?: string; dueDate?: string | null };
}

/** AC-R8, AC-R11, A13: compares the normalised input with the current values and lists what really changes. */
export function diffActionDetails(current: ActionDetails, input: ActionDetailsInput): DetailsDiff {
  const diff: DetailsDiff = { fields: [], changes: {}, ownerChange: null, data: {} };

  if (input.title !== undefined) {
    const title = input.title.trim();
    if (title !== current.title) {
      diff.fields.push('title');
      diff.changes.title = { from: current.title, to: title };
      diff.data.title = title;
    }
  }
  if (input.description !== undefined) {
    const description = normalizeDescription(input.description);
    if (description !== current.description) {
      diff.fields.push('description');
      diff.changes.description = { changed: true };
      diff.data.description = description;
    }
  }
  if (input.ownerId !== undefined && input.ownerId !== current.ownerId) {
    diff.fields.push('ownerId');
    diff.ownerChange = { fromId: current.ownerId, toId: input.ownerId };
    diff.data.ownerId = input.ownerId;
  }
  if (input.dueDate !== undefined && input.dueDate !== current.dueDate) {
    diff.fields.push('dueDate');
    diff.changes.dueDate = { from: current.dueDate, to: input.dueDate };
    diff.data.dueDate = input.dueDate;
  }
  return diff;
}

export interface PermissionInput {
  /** `null` for a server-side caller without a viewer: every permission is `false`. */
  viewerId: string | null;
  viewerRole: IncidentRole | null;
  ownerId: string;
  type: ActionType;
  incidentStatus: IncidentStatus;
}

/** Spec section 4.4, A11: what the UI may show. The server still checks every call. */
export function actionPermissions(input: PermissionInput): { canChangeStatus: boolean; canEdit: boolean } {
  if (input.viewerId === null) return { canChangeStatus: false, canEdit: false };
  const allowed = authorizeActionWrite({ ...input, viewerId: input.viewerId }).ok;
  return {
    canChangeStatus: allowed && checkClosedForStatus(input).ok,
    canEdit: allowed && checkClosedForEdit(input).ok,
  };
}
