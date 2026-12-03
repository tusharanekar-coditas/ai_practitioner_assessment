import type { AppRole, IncidentRole } from '@im/shared';

/**
 * Pure people rules (CONTEXT.md section 3.1, NFR-5): no I/O. Each function takes the incident's current participants
 * (read under the incident row lock) and returns `{ ok: true, ... }` or `{ ok: false, code }`. Rules are split in
 * `authorize*` (403) and `check*` (409 and the like) so the service can put `INCIDENT_CLOSED` between them (C1, P7).
 */

/** One current participant, with whether their account is active. */
export interface ParticipantState {
  userId: string;
  role: IncidentRole;
  isActive: boolean;
}

/** A user a request refers to (loaded by the service), whether or not they are a participant. */
export interface TargetUser {
  id: string;
  isActive: boolean;
}

/** Roles that can be given to a person other than through a hand-off (`COMMANDER` moves only by hand-off, PE-R8). */
export type AssignableRole = Exclude<IncidentRole, 'COMMANDER'>;

export type Fail<C extends string> = { ok: false; code: C };
export type Ok<T extends object = object> = { ok: true } & T;
export type Result<C extends string, T extends object = object> = Ok<T> | Fail<C>;

const fail = <C extends string>(code: C): Fail<C> => ({ ok: false, code });

const holderOf = (ps: readonly ParticipantState[], role: IncidentRole) => ps.find((p) => p.role === role);

/** Finds a participant by user id. */
export function findParticipant(
  ps: readonly ParticipantState[],
  userId: string,
): Result<'PARTICIPANT_NOT_FOUND', { participant: ParticipantState }> {
  const participant = ps.find((p) => p.userId === userId);
  return participant ? { ok: true, participant } : fail('PARTICIPANT_NOT_FOUND');
}

/** The one IC (PE-R1). More or fewer is a broken invariant, so this throws (a 500, never a user-facing code). */
export function commanderOf(ps: readonly ParticipantState[]): ParticipantState {
  const commanders = ps.filter((p) => p.role === 'COMMANDER');
  if (commanders.length !== 1) {
    throw new Error(`Expected exactly one COMMANDER, found ${commanders.length}`);
  }
  return commanders[0]!;
}

/** UC-1. Anyone may join, once (PE-R3, PE-R6). The role is already limited to Responder / Observer by the schema. */
export function checkJoin(ps: readonly ParticipantState[], actorId: string): Result<'ALREADY_PARTICIPANT'> {
  return ps.some((p) => p.userId === actorId) ? fail('ALREADY_PARTICIPANT') : { ok: true };
}

/** Add, change others' roles, remove: IC only; Admins get nothing extra here (PE-R7). */
export function authorizeManage(ps: readonly ParticipantState[], actorId: string): Result<'FORBIDDEN'> {
  return commanderOf(ps).userId === actorId ? { ok: true } : fail('FORBIDDEN');
}

/** UC-2. Order: inactive, already a participant, Comms Lead taken (PE-R11, PE-R3, PE-R2). */
export function checkAdd(
  ps: readonly ParticipantState[],
  target: TargetUser,
  role: AssignableRole,
): Result<'USER_INACTIVE' | 'ALREADY_PARTICIPANT' | 'COMMS_LEAD_TAKEN'> {
  if (!target.isActive) return fail('USER_INACTIVE');
  if (ps.some((p) => p.userId === target.id)) return fail('ALREADY_PARTICIPANT');
  if (role === 'COMMS_LEAD' && holderOf(ps, 'COMMS_LEAD')) return fail('COMMS_LEAD_TAKEN');
  return { ok: true };
}

/**
 * UC-3 / UC-4. The IC may change anyone's role, their own included (the rule check then says "hand off", P8).
 * Anyone else may only change their own role, and never promote themself to Comms Lead (PE-R12).
 */
export function authorizeRoleChange(
  ps: readonly ParticipantState[],
  actorId: string,
  targetId: string,
  role: AssignableRole,
): Result<'FORBIDDEN', { path: 'IC' | 'SELF' }> {
  if (commanderOf(ps).userId === actorId) return { ok: true, path: 'IC' };
  if (actorId === targetId && role !== 'COMMS_LEAD') return { ok: true, path: 'SELF' };
  return fail('FORBIDDEN');
}

/** Order: the IC must hand off, same role is a no-op (PE-R15), inactive, Comms Lead taken (PE-R8, R15, R11, R2). */
export function checkRoleChange(
  ps: readonly ParticipantState[],
  target: ParticipantState,
  role: AssignableRole,
): Result<'COMMANDER_MUST_HAND_OFF' | 'NO_CHANGE' | 'USER_INACTIVE' | 'COMMS_LEAD_TAKEN'> {
  if (target.role === 'COMMANDER') return fail('COMMANDER_MUST_HAND_OFF');
  if (target.role === role) return fail('NO_CHANGE');
  if (!target.isActive) return fail('USER_INACTIVE');
  // A target who already holds Comms Lead was answered by NO_CHANGE above, so any holder here is someone else.
  if (role === 'COMMS_LEAD' && holderOf(ps, 'COMMS_LEAD')) return fail('COMMS_LEAD_TAKEN');
  return { ok: true };
}

/** UC-5. The caller has already run `findParticipant` for the actor. The IC cannot leave (PE-R8). */
export function checkLeave(
  ps: readonly ParticipantState[],
  actorId: string,
): Result<'COMMANDER_MUST_HAND_OFF'> {
  return commanderOf(ps).userId === actorId ? fail('COMMANDER_MUST_HAND_OFF') : { ok: true };
}

/** UC-6. The IC cannot be removed (PE-R8). */
export function checkRemove(
  ps: readonly ParticipantState[],
  targetId: string,
): Result<'COMMANDER_MUST_HAND_OFF'> {
  return commanderOf(ps).userId === targetId ? fail('COMMANDER_MUST_HAND_OFF') : { ok: true };
}

/** UC-7. The IC (an Admin who is IC too) hands off; an Admin who is not the IC reassigns (PE-R9, PE-R10). */
export function authorizeHandoff(
  ps: readonly ParticipantState[],
  actor: { id: string; appRole: AppRole },
): Result<'FORBIDDEN', { path: 'IC' | 'ADMIN' }> {
  if (commanderOf(ps).userId === actor.id) return { ok: true, path: 'IC' };
  if (actor.appRole === 'ADMIN') return { ok: true, path: 'ADMIN' };
  return fail('FORBIDDEN');
}

export interface HandoffPlan {
  fromUserId: string;
  toUserId: string;
  /** The target's role before the hand-off, or `null` when they are added by an Admin reassign. */
  targetPreviousRole: IncidentRole | null;
  /** `true` when the target is not a participant yet (Admin path only): they are added as `COMMANDER`. */
  addTarget: boolean;
  formerRole: AssignableRole;
}

/**
 * UC-7. Order: not a participant (IC path only, P9), inactive, already IC, Comms Lead taken. The Comms Lead slot counts
 * as free when the target holds it, because they leave it (PE-R9).
 */
export function planHandoff(
  ps: readonly ParticipantState[],
  path: 'IC' | 'ADMIN',
  target: TargetUser,
  formerRole: AssignableRole,
): Result<'PARTICIPANT_NOT_FOUND' | 'USER_INACTIVE' | 'ALREADY_COMMANDER' | 'COMMS_LEAD_TAKEN', HandoffPlan> {
  const current = ps.find((p) => p.userId === target.id);
  if (!current && path === 'IC') return fail('PARTICIPANT_NOT_FOUND');
  if (!target.isActive) return fail('USER_INACTIVE');
  if (current?.role === 'COMMANDER') return fail('ALREADY_COMMANDER');
  const holder = holderOf(ps, 'COMMS_LEAD');
  if (formerRole === 'COMMS_LEAD' && holder && holder.userId !== target.id) return fail('COMMS_LEAD_TAKEN');
  return {
    ok: true,
    fromUserId: commanderOf(ps).userId,
    toUserId: target.id,
    targetPreviousRole: current?.role ?? null,
    addTarget: !current,
    formerRole,
  };
}

/** The `{ from, to }` pair of a role change, for the timeline entry. */
export function diffRole(from: IncidentRole, to: IncidentRole): { from: IncidentRole; to: IncidentRole } {
  return { from, to };
}
