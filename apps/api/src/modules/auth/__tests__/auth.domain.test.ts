import { describe, expect, it } from 'vitest';
import type { ThrottleState } from '../auth.domain';
import {
  EMPTY_THROTTLE_STATE,
  checkAdminReset,
  checkDeactivate,
  checkRoleChange,
  isAllowedWhilePasswordChangeRequired,
  isLocked,
  nextThrottleState,
  normalizeEmail,
} from '../auth.domain';

const MIN = 60 * 1000;
const t0 = new Date('2026-12-03T10:00:00.000Z');
const at = (minutes: number) => new Date(t0.getTime() + minutes * MIN);

const member = { id: 'm1', appRole: 'MEMBER', isActive: true } as const;
const admin = { id: 'a1', appRole: 'ADMIN', isActive: true } as const;

describe('normalizeEmail', () => {
  it('TC-1.3-01 trims and lower-cases', () => {
    expect(normalizeEmail('  A@B.Com ')).toBe('a@b.com');
  });
});

describe('nextThrottleState', () => {
  const failures = (count: number, start = t0): ThrottleState => ({
    failedCount: count,
    windowStart: start,
    lockedUntil: null,
  });

  it('TC-1.3-02 first failure opens a window', () => {
    expect(nextThrottleState(EMPTY_THROTTLE_STATE, 'failure', t0)).toEqual({
      failedCount: 1,
      windowStart: t0,
      lockedUntil: null,
    });
  });

  it('TC-1.3-03 4th failure within 15 min is not locked', () => {
    const next = nextThrottleState(failures(3), 'failure', at(5));
    expect(next).toEqual({ failedCount: 4, windowStart: t0, lockedUntil: null });
  });

  it('TC-1.3-04 5th failure locks for 15 min and resets count and window', () => {
    const next = nextThrottleState(failures(4), 'failure', at(5));
    expect(next).toEqual({ failedCount: 0, windowStart: null, lockedUntil: at(20) });
  });

  it('TC-1.3-05 a failure 16 min after the window start opens a new window', () => {
    const next = nextThrottleState(failures(4), 'failure', at(16));
    expect(next).toEqual({ failedCount: 1, windowStart: at(16), lockedUntil: null });
  });

  it('a failure exactly 15 min after the window start opens a new window', () => {
    expect(nextThrottleState(failures(4), 'failure', at(15))).toMatchObject({
      failedCount: 1,
      windowStart: at(15),
    });
  });

  it('TC-1.3-06 success clears the state', () => {
    expect(nextThrottleState(failures(3), 'success', at(1))).toEqual(EMPTY_THROTTLE_STATE);
  });

  it('a failure while the email is locked keeps the lock unchanged', () => {
    const locked: ThrottleState = { failedCount: 0, windowStart: null, lockedUntil: at(15) };
    expect(nextThrottleState(locked, 'failure', at(5))).toEqual(locked);
  });

  it('a failure after an expired lock starts fresh and clears the old lock', () => {
    const locked: ThrottleState = { failedCount: 0, windowStart: null, lockedUntil: at(15) };
    expect(nextThrottleState(locked, 'failure', at(20))).toEqual({
      failedCount: 1,
      windowStart: at(20),
      lockedUntil: null,
    });
  });
});

describe('isLocked', () => {
  it('TC-1.3-07 locked 10 min ahead, not locked in the past or exactly now', () => {
    const state = (lockedUntil: Date | null): ThrottleState => ({
      failedCount: 0,
      windowStart: null,
      lockedUntil,
    });
    expect(isLocked(state(at(10)), t0)).toEqual({ locked: true, retryAfterSeconds: 600 });
    expect(isLocked(state(at(-1)), t0)).toEqual({ locked: false, retryAfterSeconds: 0 });
    expect(isLocked(state(t0), t0)).toEqual({ locked: false, retryAfterSeconds: 0 });
    expect(isLocked(state(null), t0).locked).toBe(false);
  });

  it('rounds retryAfterSeconds up', () => {
    const state: ThrottleState = {
      failedCount: 0,
      windowStart: null,
      lockedUntil: new Date(t0.getTime() + 1500),
    };
    expect(isLocked(state, t0).retryAfterSeconds).toBe(2);
  });
});

describe('checkDeactivate', () => {
  const base = { actorId: 'a1', activeAdminCount: 3, commandedIncidents: [] };

  it('TC-1.3-08 refuses self', () => {
    const r = checkDeactivate({ ...base, target: admin });
    expect(r).toMatchObject({ ok: false, code: 'SELF_ACTION_NOT_ALLOWED' });
  });

  it('TC-1.3-09 refuses an Incident Commander and lists the incidents', () => {
    const incidents = [{ id: 'i1', number: 'INC-0001' }];
    const r = checkDeactivate({ ...base, target: member, commandedIncidents: incidents });
    expect(r).toMatchObject({ ok: false, code: 'USER_IS_COMMANDER', details: { incidents } });
  });

  it('TC-1.3-10 refuses the last active Admin', () => {
    const r = checkDeactivate({ ...base, target: { ...admin, id: 'a2' }, activeAdminCount: 1 });
    expect(r).toMatchObject({ ok: false, code: 'LAST_ADMIN' });
  });

  it('TC-1.3-11 allows an Admin when two are active, and a Member', () => {
    expect(checkDeactivate({ ...base, target: { ...admin, id: 'a2' }, activeAdminCount: 2 })).toEqual({
      ok: true,
    });
    expect(checkDeactivate({ ...base, target: member, activeAdminCount: 1 })).toEqual({ ok: true });
  });

  it('TC-1.3-12 reports self first, then commander, then last Admin', () => {
    const incidents = [{ id: 'i1', number: 'INC-0001' }];
    const everything = { actorId: 'a1', target: admin, activeAdminCount: 1, commandedIncidents: incidents };
    expect(checkDeactivate(everything)).toMatchObject({ code: 'SELF_ACTION_NOT_ALLOWED' });
    expect(checkDeactivate({ ...everything, actorId: 'a9' })).toMatchObject({ code: 'USER_IS_COMMANDER' });
    expect(checkDeactivate({ ...everything, actorId: 'a9', commandedIncidents: [] })).toMatchObject({
      code: 'LAST_ADMIN',
    });
  });

  it('TC-1.3-13 an already inactive user is ok (idempotent)', () => {
    const inactive = { ...member, isActive: false };
    expect(checkDeactivate({ ...base, target: inactive })).toEqual({ ok: true });
    expect(checkDeactivate({ ...base, actorId: 'm1', target: inactive })).toEqual({ ok: true });
  });
});

describe('checkRoleChange', () => {
  it('TC-1.3-14 refuses self', () => {
    const r = checkRoleChange({ actorId: 'a1', target: admin, newRole: 'MEMBER', activeAdminCount: 3 });
    expect(r).toMatchObject({ ok: false, code: 'SELF_ACTION_NOT_ALLOWED' });
  });

  it('TC-1.3-15 refuses demoting the last active Admin, allows it with two', () => {
    const target = { ...admin, id: 'a2' };
    expect(checkRoleChange({ actorId: 'a1', target, newRole: 'MEMBER', activeAdminCount: 1 })).toMatchObject({
      ok: false,
      code: 'LAST_ADMIN',
    });
    expect(checkRoleChange({ actorId: 'a1', target, newRole: 'MEMBER', activeAdminCount: 2 })).toEqual({
      ok: true,
    });
  });

  it('TC-1.3-16 allows promoting a Member, demoting an inactive Admin, and a same-role change', () => {
    expect(checkRoleChange({ actorId: 'a1', target: member, newRole: 'ADMIN', activeAdminCount: 1 })).toEqual(
      {
        ok: true,
      },
    );
    const inactiveAdmin = { id: 'a3', appRole: 'ADMIN', isActive: false } as const;
    expect(
      checkRoleChange({ actorId: 'a1', target: inactiveAdmin, newRole: 'MEMBER', activeAdminCount: 1 }),
    ).toEqual({ ok: true });
    expect(
      checkRoleChange({ actorId: 'a1', target: member, newRole: 'MEMBER', activeAdminCount: 1 }),
    ).toEqual({
      ok: true,
    });
    // Same role on yourself is not a role change.
    expect(checkRoleChange({ actorId: 'a1', target: admin, newRole: 'ADMIN', activeAdminCount: 1 })).toEqual({
      ok: true,
    });
  });
});

describe('checkAdminReset', () => {
  it('TC-1.3-17 refuses self, allows another user', () => {
    expect(checkAdminReset({ actorId: 'a1', targetId: 'a1' })).toMatchObject({
      ok: false,
      code: 'SELF_ACTION_NOT_ALLOWED',
    });
    expect(checkAdminReset({ actorId: 'a1', targetId: 'm1' })).toEqual({ ok: true });
  });
});

describe('isAllowedWhilePasswordChangeRequired', () => {
  it('TC-1.3-18 allows me, change-password and logout', () => {
    expect(isAllowedWhilePasswordChangeRequired('GET', '/auth/me')).toBe(true);
    expect(isAllowedWhilePasswordChangeRequired('POST', '/auth/change-password')).toBe(true);
    expect(isAllowedWhilePasswordChangeRequired('POST', '/auth/logout')).toBe(true);
  });

  it('TC-1.3-19 refuses everything else', () => {
    expect(isAllowedWhilePasswordChangeRequired('GET', '/users')).toBe(false);
    expect(isAllowedWhilePasswordChangeRequired('GET', '/auth/change-password')).toBe(false);
    expect(isAllowedWhilePasswordChangeRequired('POST', '/users')).toBe(false);
  });

  it('accepts the /api/v1 prefix, a query string, a trailing slash and lower-case methods', () => {
    expect(isAllowedWhilePasswordChangeRequired('get', '/api/v1/auth/me?x=1')).toBe(true);
    expect(isAllowedWhilePasswordChangeRequired('POST', '/api/v1/auth/logout/')).toBe(true);
    expect(isAllowedWhilePasswordChangeRequired('GET', '/api/v1/users')).toBe(false);
  });
});
