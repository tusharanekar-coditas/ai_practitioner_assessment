import { describe, expect, it } from 'vitest';
import { ROLE_ORDER } from '../role-order.js';
import {
  addParticipantSchema,
  changeParticipantRoleSchema,
  handoffCommanderSchema,
  joinParticipantSchema,
  participantParamsSchema,
  participantViewSchema,
} from '../schemas.js';

const U = '11111111-1111-4111-8111-111111111111';
const I = '22222222-2222-4222-8222-222222222222';

describe('joinParticipantSchema', () => {
  it('TC-1.2-01 accepts RESPONDER and OBSERVER, rejects COMMANDER, COMMS_LEAD, missing and lower case', () => {
    const ok = (role: unknown) => joinParticipantSchema.safeParse({ role }).success;
    expect(ok('RESPONDER')).toBe(true);
    expect(ok('OBSERVER')).toBe(true);
    expect(ok('COMMANDER')).toBe(false);
    expect(ok('COMMS_LEAD')).toBe(false);
    expect(ok(undefined)).toBe(false);
    expect(ok('responder')).toBe(false);
  });

  it('ignores extra keys, so a body userId can never reach the service', () => {
    expect(joinParticipantSchema.parse({ role: 'RESPONDER', userId: U })).toEqual({ role: 'RESPONDER' });
  });
});

describe('addParticipantSchema', () => {
  it('TC-1.2-02 accepts COMMS_LEAD, rejects COMMANDER and a non-UUID userId', () => {
    expect(addParticipantSchema.safeParse({ userId: U, role: 'COMMS_LEAD' }).success).toBe(true);
    expect(addParticipantSchema.safeParse({ userId: U, role: 'COMMANDER' }).success).toBe(false);
    expect(addParticipantSchema.safeParse({ userId: 'abc', role: 'RESPONDER' }).success).toBe(false);
  });
});

describe('changeParticipantRoleSchema', () => {
  it('TC-1.2-03 rejects COMMANDER, accepts the three assignable roles', () => {
    expect(changeParticipantRoleSchema.safeParse({ role: 'COMMANDER' }).success).toBe(false);
    for (const role of ['COMMS_LEAD', 'RESPONDER', 'OBSERVER']) {
      expect(changeParticipantRoleSchema.safeParse({ role }).success).toBe(true);
    }
  });
});

describe('handoffCommanderSchema', () => {
  it('TC-1.2-04 defaults formerCommanderRole to RESPONDER, rejects COMMANDER and a missing userId', () => {
    expect(handoffCommanderSchema.parse({ userId: U })).toEqual({
      userId: U,
      formerCommanderRole: 'RESPONDER',
    });
    expect(
      handoffCommanderSchema.parse({ userId: U, formerCommanderRole: 'COMMS_LEAD' }).formerCommanderRole,
    ).toBe('COMMS_LEAD');
    expect(handoffCommanderSchema.safeParse({ userId: U, formerCommanderRole: 'COMMANDER' }).success).toBe(
      false,
    );
    expect(handoffCommanderSchema.safeParse({}).success).toBe(false);
  });
});

describe('ROLE_ORDER', () => {
  it('TC-1.2-05 lists the roles in display order', () => {
    expect([...ROLE_ORDER]).toEqual(['COMMANDER', 'COMMS_LEAD', 'RESPONDER', 'OBSERVER']);
  });
});

describe('participantViewSchema', () => {
  const view = {
    userId: U,
    name: 'Ida IC',
    email: 'ida@x.test',
    isActive: true,
    role: 'COMMANDER',
    joinedAt: '2026-12-03T10:00:00.000Z',
    roleSince: '2026-12-03T10:00:00.000Z',
    addedBy: { id: U, name: 'Ida IC' },
  };

  it('TC-1.2-06 parses a full view and rejects one without isActive', () => {
    expect(participantViewSchema.safeParse(view).success).toBe(true);
    const { isActive: _omitted, ...rest } = view;
    expect(participantViewSchema.safeParse(rest).success).toBe(false);
  });
});

describe('participantParamsSchema', () => {
  it('requires UUIDs and treats userId as optional', () => {
    expect(participantParamsSchema.safeParse({ incidentId: I }).success).toBe(true);
    expect(participantParamsSchema.safeParse({ incidentId: I, userId: U }).success).toBe(true);
    expect(participantParamsSchema.safeParse({ incidentId: 'abc' }).success).toBe(false);
    expect(participantParamsSchema.safeParse({ incidentId: I, userId: 'me' }).success).toBe(false);
  });
});
