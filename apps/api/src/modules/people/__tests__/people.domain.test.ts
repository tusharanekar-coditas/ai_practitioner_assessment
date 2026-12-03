import { describe, expect, it } from 'vitest';
import type { ParticipantState } from '../people.domain';
import {
  authorizeHandoff,
  authorizeManage,
  authorizeRoleChange,
  checkAdd,
  checkJoin,
  checkLeave,
  checkRemove,
  checkRoleChange,
  commanderOf,
  diffRole,
  findParticipant,
  planHandoff,
} from '../people.domain';

const p = (userId: string, role: ParticipantState['role'], isActive = true): ParticipantState => ({
  userId,
  role,
  isActive,
});

// Fixture of testcases.md: `inc` has ic, resp, resp2, obs and gone (deactivated); `cl` is added only where stated.
const ic = p('ic', 'COMMANDER');
const cl = p('cl', 'COMMS_LEAD');
const resp = p('resp', 'RESPONDER');
const resp2 = p('resp2', 'RESPONDER');
const obs = p('obs', 'OBSERVER');
const gone = p('gone', 'RESPONDER', false);
const ps = [ic, resp, resp2, obs, gone];
const psCl = [ic, cl, resp, resp2, obs, gone];

const outsider = { id: 'outsider', isActive: true };
const inactive = { id: 'inactive', isActive: false };

describe('findParticipant', () => {
  it('returns the participant or PARTICIPANT_NOT_FOUND', () => {
    expect(findParticipant(ps, 'resp')).toEqual({ ok: true, participant: resp });
    expect(findParticipant(ps, 'outsider')).toEqual({ ok: false, code: 'PARTICIPANT_NOT_FOUND' });
  });
});

describe('commanderOf', () => {
  it('TC-1.3-21 returns the IC and throws on 0 or 2 commanders', () => {
    expect(commanderOf(ps)).toBe(ic);
    expect(() => commanderOf([resp, obs])).toThrow('exactly one COMMANDER');
    expect(() => commanderOf([ic, p('other', 'COMMANDER')])).toThrow('found 2');
  });
});

describe('checkJoin', () => {
  it('TC-1.3-01 outsider ok; any participant is ALREADY_PARTICIPANT', () => {
    expect(checkJoin(ps, 'outsider')).toEqual({ ok: true });
    expect(checkJoin(ps, 'obs')).toEqual({ ok: false, code: 'ALREADY_PARTICIPANT' });
    expect(checkJoin(ps, 'ic')).toEqual({ ok: false, code: 'ALREADY_PARTICIPANT' });
  });
});

describe('authorizeManage', () => {
  it('TC-1.3-02 only the IC is ok', () => {
    expect(authorizeManage(psCl, 'ic')).toEqual({ ok: true });
    for (const id of ['cl', 'resp', 'obs', 'outsider']) {
      expect(authorizeManage(psCl, id)).toEqual({ ok: false, code: 'FORBIDDEN' });
    }
  });
});

describe('checkAdd', () => {
  it('TC-1.3-03 ok, USER_INACTIVE, ALREADY_PARTICIPANT', () => {
    expect(checkAdd(ps, outsider, 'RESPONDER')).toEqual({ ok: true });
    expect(checkAdd(ps, inactive, 'RESPONDER')).toEqual({ ok: false, code: 'USER_INACTIVE' });
    expect(checkAdd(ps, { id: 'resp', isActive: true }, 'OBSERVER')).toEqual({
      ok: false,
      code: 'ALREADY_PARTICIPANT',
    });
  });

  it('TC-1.3-04 COMMS_LEAD_TAKEN only when a Comms Lead exists', () => {
    expect(checkAdd(psCl, outsider, 'COMMS_LEAD')).toEqual({ ok: false, code: 'COMMS_LEAD_TAKEN' });
    expect(checkAdd(ps, outsider, 'COMMS_LEAD')).toEqual({ ok: true });
    expect(checkAdd(psCl, outsider, 'OBSERVER')).toEqual({ ok: true });
  });

  it('TC-1.3-05 an inactive participant gets USER_INACTIVE first', () => {
    expect(checkAdd(ps, { id: 'gone', isActive: false }, 'RESPONDER')).toEqual({
      ok: false,
      code: 'USER_INACTIVE',
    });
  });
});

describe('authorizeRoleChange', () => {
  it('TC-1.3-06 the IC takes the IC path for anyone, themself included', () => {
    expect(authorizeRoleChange(ps, 'ic', 'resp', 'OBSERVER')).toEqual({ ok: true, path: 'IC' });
    expect(authorizeRoleChange(ps, 'ic', 'ic', 'RESPONDER')).toEqual({ ok: true, path: 'IC' });
    expect(authorizeRoleChange(ps, 'ic', 'ic', 'COMMS_LEAD')).toEqual({ ok: true, path: 'IC' });
  });

  it('TC-1.3-07 others may change their own role, and a Comms Lead may step down', () => {
    expect(authorizeRoleChange(psCl, 'resp', 'resp', 'OBSERVER')).toEqual({ ok: true, path: 'SELF' });
    expect(authorizeRoleChange(psCl, 'cl', 'cl', 'RESPONDER')).toEqual({ ok: true, path: 'SELF' });
    expect(authorizeRoleChange(psCl, 'obs', 'obs', 'RESPONDER')).toEqual({ ok: true, path: 'SELF' });
  });

  it('TC-1.3-08 no self-promotion to COMMS_LEAD and no changing other people', () => {
    expect(authorizeRoleChange(ps, 'resp', 'resp', 'COMMS_LEAD')).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(authorizeRoleChange(ps, 'resp', 'obs', 'RESPONDER')).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(authorizeRoleChange(ps, 'outsider', 'resp', 'RESPONDER')).toEqual({
      ok: false,
      code: 'FORBIDDEN',
    });
  });
});

describe('checkRoleChange', () => {
  it('TC-1.3-09 the IC must hand off', () => {
    expect(checkRoleChange(ps, ic, 'RESPONDER')).toEqual({ ok: false, code: 'COMMANDER_MUST_HAND_OFF' });
  });

  it('TC-1.3-10 the same role is NO_CHANGE, even for a deactivated participant', () => {
    expect(checkRoleChange(ps, resp, 'RESPONDER')).toEqual({ ok: false, code: 'NO_CHANGE' });
    expect(checkRoleChange(ps, gone, 'RESPONDER')).toEqual({ ok: false, code: 'NO_CHANGE' });
  });

  it('TC-1.3-11 a deactivated participant cannot get a new role', () => {
    expect(checkRoleChange(ps, gone, 'OBSERVER')).toEqual({ ok: false, code: 'USER_INACTIVE' });
  });

  it('TC-1.3-12 COMMS_LEAD_TAKEN, NO_CHANGE for the holder, ok when free', () => {
    expect(checkRoleChange(psCl, resp, 'COMMS_LEAD')).toEqual({ ok: false, code: 'COMMS_LEAD_TAKEN' });
    expect(checkRoleChange(psCl, cl, 'COMMS_LEAD')).toEqual({ ok: false, code: 'NO_CHANGE' });
    expect(checkRoleChange(ps, resp, 'COMMS_LEAD')).toEqual({ ok: true });
    expect(checkRoleChange(psCl, resp, 'OBSERVER')).toEqual({ ok: true });
  });
});

describe('checkLeave / checkRemove', () => {
  it('TC-1.3-13 the IC cannot leave', () => {
    expect(checkLeave(ps, 'ic')).toEqual({ ok: false, code: 'COMMANDER_MUST_HAND_OFF' });
    expect(checkLeave(ps, 'resp')).toEqual({ ok: true });
  });

  it('TC-1.3-14 the IC cannot be removed; others, deactivated ones included, can', () => {
    expect(checkRemove(psCl, 'ic')).toEqual({ ok: false, code: 'COMMANDER_MUST_HAND_OFF' });
    expect(checkRemove(psCl, 'gone')).toEqual({ ok: true });
    expect(checkRemove(psCl, 'cl')).toEqual({ ok: true });
  });
});

describe('authorizeHandoff', () => {
  it('TC-1.3-15 IC path, Admin path, FORBIDDEN', () => {
    expect(authorizeHandoff(ps, { id: 'ic', appRole: 'MEMBER' })).toEqual({ ok: true, path: 'IC' });
    expect(authorizeHandoff(ps, { id: 'ic', appRole: 'ADMIN' })).toEqual({ ok: true, path: 'IC' });
    expect(authorizeHandoff(ps, { id: 'admin', appRole: 'ADMIN' })).toEqual({ ok: true, path: 'ADMIN' });
    expect(authorizeHandoff(ps, { id: 'resp', appRole: 'ADMIN' })).toEqual({ ok: true, path: 'ADMIN' });
    expect(authorizeHandoff(ps, { id: 'resp', appRole: 'MEMBER' })).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(authorizeHandoff(ps, { id: 'outsider', appRole: 'MEMBER' })).toEqual({
      ok: false,
      code: 'FORBIDDEN',
    });
  });
});

describe('planHandoff', () => {
  it('TC-1.3-16 IC path: a target who is not a participant is PARTICIPANT_NOT_FOUND', () => {
    expect(planHandoff(ps, 'IC', outsider, 'RESPONDER')).toEqual({
      ok: false,
      code: 'PARTICIPANT_NOT_FOUND',
    });
  });

  it('TC-1.3-17 inactive and already IC', () => {
    expect(planHandoff(ps, 'IC', { id: 'gone', isActive: false }, 'RESPONDER')).toEqual({
      ok: false,
      code: 'USER_INACTIVE',
    });
    expect(planHandoff(ps, 'IC', { id: 'ic', isActive: true }, 'RESPONDER')).toEqual({
      ok: false,
      code: 'ALREADY_COMMANDER',
    });
  });

  it('TC-1.3-18 the former IC cannot take Comms Lead while someone else holds it', () => {
    expect(planHandoff(psCl, 'IC', { id: 'resp', isActive: true }, 'COMMS_LEAD')).toEqual({
      ok: false,
      code: 'COMMS_LEAD_TAKEN',
    });
  });

  it('TC-1.3-19 handing off to the Comms Lead frees the slot for the former IC', () => {
    expect(planHandoff(psCl, 'IC', { id: 'cl', isActive: true }, 'COMMS_LEAD')).toEqual({
      ok: true,
      fromUserId: 'ic',
      toUserId: 'cl',
      targetPreviousRole: 'COMMS_LEAD',
      addTarget: false,
      formerRole: 'COMMS_LEAD',
    });
  });

  it('IC path success keeps the target previous role', () => {
    expect(planHandoff(ps, 'IC', { id: 'resp', isActive: true }, 'OBSERVER')).toEqual({
      ok: true,
      fromUserId: 'ic',
      toUserId: 'resp',
      targetPreviousRole: 'RESPONDER',
      addTarget: false,
      formerRole: 'OBSERVER',
    });
  });

  it('TC-1.3-20 Admin path adds a non-participant; inactive and already-IC targets are refused', () => {
    expect(planHandoff(ps, 'ADMIN', outsider, 'RESPONDER')).toEqual({
      ok: true,
      fromUserId: 'ic',
      toUserId: 'outsider',
      targetPreviousRole: null,
      addTarget: true,
      formerRole: 'RESPONDER',
    });
    expect(planHandoff(ps, 'ADMIN', inactive, 'RESPONDER')).toEqual({ ok: false, code: 'USER_INACTIVE' });
    expect(planHandoff(ps, 'ADMIN', { id: 'ic', isActive: true }, 'RESPONDER')).toEqual({
      ok: false,
      code: 'ALREADY_COMMANDER',
    });
  });

  it('Admin path with an existing participant does not add them', () => {
    const plan = planHandoff(ps, 'ADMIN', { id: 'resp', isActive: true }, 'RESPONDER');
    expect(plan).toMatchObject({ ok: true, addTarget: false, targetPreviousRole: 'RESPONDER' });
  });
});

describe('diffRole', () => {
  it('returns from and to', () => {
    expect(diffRole('RESPONDER', 'COMMS_LEAD')).toEqual({ from: 'RESPONDER', to: 'COMMS_LEAD' });
  });
});
