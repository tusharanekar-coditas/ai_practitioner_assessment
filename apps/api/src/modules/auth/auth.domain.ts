// Pure auth rules (plan section 4.3). No I/O: unit-tested on their own (NFR-5).
import type { AppRole } from '@im/shared';
import { AuthErrorCode } from '@im/shared';

/** Failed-login tracking for one normalized email (spec section 4.3). */
export interface ThrottleState {
  failedCount: number;
  windowStart: Date | null;
  lockedUntil: Date | null;
}

export const EMPTY_THROTTLE_STATE: ThrottleState = { failedCount: 0, windowStart: null, lockedUntil: null };

/** AU-R4: 5 failures within 15 minutes lock the email for 15 minutes. */
export const MAX_FAILED_ATTEMPTS = 5;
export const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
export const LOCK_DURATION_MS = 15 * 60 * 1000;

/** Trimmed, lower-case. The service always normalizes before reading or writing an email. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * State after a login attempt. A failure opens a 15-minute window if none is open, otherwise adds 1.
 * The 5th failure in a window locks the email and resets count and window. Success clears everything.
 */
export function nextThrottleState(
  state: ThrottleState,
  outcome: 'failure' | 'success',
  now: Date,
): ThrottleState {
  if (outcome === 'success') return { ...EMPTY_THROTTLE_STATE };
  // Parallel guesses that were already in flight when the lock started must not undo it.
  if (isLocked(state, now).locked) return state;

  const windowOpen =
    state.windowStart !== null && now.getTime() - state.windowStart.getTime() < THROTTLE_WINDOW_MS;
  const failedCount = windowOpen ? state.failedCount + 1 : 1;
  const windowStart = windowOpen ? state.windowStart : now;

  if (failedCount >= MAX_FAILED_ATTEMPTS) {
    return { failedCount: 0, windowStart: null, lockedUntil: new Date(now.getTime() + LOCK_DURATION_MS) };
  }
  return { failedCount, windowStart, lockedUntil: null };
}

export function isLocked(state: ThrottleState, now: Date): { locked: boolean; retryAfterSeconds: number } {
  if (state.lockedUntil !== null && state.lockedUntil.getTime() > now.getTime()) {
    return {
      locked: true,
      retryAfterSeconds: Math.ceil((state.lockedUntil.getTime() - now.getTime()) / 1000),
    };
  }
  return { locked: false, retryAfterSeconds: 0 };
}

// ---- Admin safeguards (AU-R13 to AU-R15) ----

export interface TargetUser {
  id: string;
  appRole: AppRole;
  isActive: boolean;
}

export interface IncidentRef {
  id: string;
  number: string;
}

/** Result of a rule check: `ok`, or the error code to raise with optional details. */
export type RuleResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | typeof AuthErrorCode.SELF_ACTION_NOT_ALLOWED
        | typeof AuthErrorCode.USER_IS_COMMANDER
        | typeof AuthErrorCode.LAST_ADMIN;
      message: string;
      details?: Record<string, unknown>;
    };

const OK: RuleResult = { ok: true };

const selfAction = (what: string): RuleResult => ({
  ok: false,
  code: AuthErrorCode.SELF_ACTION_NOT_ALLOWED,
  message: `You cannot ${what} your own account`,
});

const lastAdmin = (what: string): RuleResult => ({
  ok: false,
  code: AuthErrorCode.LAST_ADMIN,
  message: `At least one active Admin is required, so this Admin cannot be ${what}`,
});

/** Deactivation order: self, then Incident Commander, then last Admin. An already inactive target is a no-op. */
export function checkDeactivate(input: {
  actorId: string;
  target: TargetUser;
  activeAdminCount: number;
  commandedIncidents: IncidentRef[];
}): RuleResult {
  const { actorId, target, activeAdminCount, commandedIncidents } = input;
  if (!target.isActive) return OK;
  if (target.id === actorId) return selfAction('deactivate');
  if (commandedIncidents.length > 0) {
    return {
      ok: false,
      code: AuthErrorCode.USER_IS_COMMANDER,
      message: 'This user is Incident Commander of an open incident. Hand off the role first',
      details: { incidents: commandedIncidents },
    };
  }
  if (target.appRole === 'ADMIN' && activeAdminCount <= 1) return lastAdmin('deactivated');
  return OK;
}

/** Role change order: no change is fine, then self, then last Admin (demoting an active Admin). */
export function checkRoleChange(input: {
  actorId: string;
  target: TargetUser;
  newRole: AppRole;
  activeAdminCount: number;
}): RuleResult {
  const { actorId, target, newRole, activeAdminCount } = input;
  if (newRole === target.appRole) return OK;
  if (target.id === actorId) return selfAction('change the role of');
  if (target.appRole === 'ADMIN' && target.isActive && activeAdminCount <= 1) return lastAdmin('demoted');
  return OK;
}

/** An Admin cannot admin-reset their own password; they use change-password instead. */
export function checkAdminReset(input: { actorId: string; targetId: string }): RuleResult {
  if (input.actorId === input.targetId) return selfAction('reset the password of');
  return OK;
}

// ---- Forced password change (AU-R6) ----

const ALLOWED_WHILE_PASSWORD_CHANGE_REQUIRED = new Set([
  'GET /auth/me',
  'POST /auth/change-password',
  'POST /auth/logout',
]);

/**
 * While `mustChangePassword` is true only `GET /auth/me`, `POST /auth/change-password` and `POST /auth/logout`
 * are allowed. `path` may carry the `/api/v1` prefix, a query string or a trailing slash.
 */
export function isAllowedWhilePasswordChangeRequired(method: string, path: string): boolean {
  const clean = path
    .replace(/\?.*$/, '')
    .replace(/^\/api\/v1(?=\/)/, '')
    .replace(/\/+$/, '');
  return ALLOWED_WHILE_PASSWORD_CHANGE_REQUIRED.has(`${method.toUpperCase()} ${clean}`);
}
