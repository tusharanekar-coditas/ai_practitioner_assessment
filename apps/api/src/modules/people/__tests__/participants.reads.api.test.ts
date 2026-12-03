import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import type { PeopleWorld } from '../../../../test/helpers/people';
import { createPeopleWorld } from '../../../../test/helpers/people';
import { createParticipantService } from '../index';

const { prisma, services } = createTestApp();
const participants = createParticipantService({ prisma, userService: services.userService });

let w: PeopleWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createPeopleWorld();
});
afterAll(disconnect);

describe('T-E.2 read functions on the people fixtures', () => {
  it('TC-E.2-01 getRole returns the role or null', async () => {
    expect(await participants.getRole(w.inc.id, w.resp.id)).toBe('RESPONDER');
    expect(await participants.getRole(w.inc.id, w.outsider.id)).toBeNull();
  });

  it('TC-E.2-02 getRole works on a CLOSED incident and returns null for an unknown incident', async () => {
    expect(await participants.getRole(w.closedInc.id, w.ic.id)).toBe('COMMANDER');
    expect(await participants.getRole('9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f', w.ic.id)).toBeNull();
  });

  it('TC-E.2-03..05 requireIncidentRole returns the role or throws 403 with details', async () => {
    const roles = ['RESPONDER', 'COMMANDER'] as const;
    expect(await participants.requireIncidentRole(w.inc.id, w.resp.id, roles)).toBe('RESPONDER');
    await expect(participants.requireIncidentRole(w.inc.id, w.outsider.id, roles)).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
      details: { requiredRoles: ['RESPONDER', 'COMMANDER'], actualRole: null },
    });
    await expect(participants.requireIncidentRole(w.inc.id, w.obs.id, roles)).rejects.toMatchObject({
      status: 403,
      details: { actualRole: 'OBSERVER' },
    });
  });

  it('TC-E.2-06/07 no Admin bypass and no status check', async () => {
    await expect(participants.requireIncidentRole(w.inc.id, w.admin.id, ['COMMANDER'])).rejects.toMatchObject(
      {
        status: 403,
      },
    );
    expect(await participants.requireIncidentRole(w.closedInc.id, w.ic.id, ['COMMANDER'])).toBe('COMMANDER');
  });

  it('TC-E.2-08 getRole reads inside the given transaction only when asked', async () => {
    await prisma.$transaction(async (tx) => {
      await tx.participant.create({
        data: { incidentId: w.inc.id, userId: w.outsider.id, role: 'RESPONDER', addedById: w.outsider.id },
      });
      expect(await participants.getRole(w.inc.id, w.outsider.id, { tx })).toBe('RESPONDER');
      expect(await participants.getRole(w.inc.id, w.outsider.id)).toBeNull();
    });
  });

  it('TC-E.2-09..11 getCommander and getCommanders (exactly one query for many incidents)', async () => {
    expect(await participants.getCommander(w.inc.id)).toEqual({
      id: w.ic.id,
      name: w.ic.name,
      email: w.ic.email,
    });
    const participantSpy = vi.spyOn(prisma.participant, 'findMany');
    const userSpy = vi.spyOn(prisma.user, 'findMany');
    const map = await participants.getCommanders([w.inc.id, w.resolvedInc.id, w.closedInc.id]);
    expect(map.size).toBe(3);
    expect([...map.values()].every((u) => u.id === w.ic.id)).toBe(true);
    expect(participantSpy.mock.calls.length + userSpy.mock.calls.length).toBe(1);

    participantSpy.mockClear();
    expect((await participants.getCommanders([])).size).toBe(0);
    expect(participantSpy).not.toHaveBeenCalled();
  });

  it('TC-E.2-12/13 listOpenIncidentsCommandedBy skips CLOSED incidents and non-commanders', async () => {
    const list = await participants.listOpenIncidentsCommandedBy(w.ic.id);
    expect(list).toEqual([
      { id: w.inc.id, number: w.inc.number },
      { id: w.resolvedInc.id, number: w.resolvedInc.number },
    ]);
    expect(list[0]!.number).toMatch(/^INC-\d{4}$/);
    expect(await participants.listOpenIncidentsCommandedBy(w.resp.id)).toEqual([]);
  });
});
