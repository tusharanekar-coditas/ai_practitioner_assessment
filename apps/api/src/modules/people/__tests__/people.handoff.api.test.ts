import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, testPrisma, truncateAll } from '../../../../test/helpers/db';
import { addParticipant } from '../../../../test/helpers/incidents';
import type { PeopleWorld } from '../../../../test/helpers/people';
import { captureEvents, createPeopleWorld, rolesOf, timelineOf } from '../../../../test/helpers/people';
import type { TestUser } from '../../../../test/helpers/users';

const t = createTestApp();
const { app, eventBus } = t;
const prisma = testPrisma();
const capture = captureEvents(eventBus);

const UNKNOWN_ID = '9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f';
const PEOPLE_TYPES = [
  'PARTICIPANT_JOINED',
  'PARTICIPANT_ADDED',
  'PARTICIPANT_ROLE_CHANGED',
  'PARTICIPANT_LEFT',
  'PARTICIPANT_REMOVED',
  'COMMANDER_CHANGED',
];

let w: PeopleWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createPeopleWorld();
  capture.clear();
});
afterAll(disconnect);

const handoff = async (user: TestUser, incidentId: string, body: object) =>
  (await loginAs(app, user)).post(`${API}/incidents/${incidentId}/commander`).send(body);

async function expectNoSideEffects(incidentId: string, before: Map<string, string>) {
  expect(await rolesOf(incidentId)).toEqual(before);
  expect(await timelineOf(incidentId, PEOPLE_TYPES)).toEqual([]);
  expect(capture.withPrefix('participant.')).toEqual([]);
}

async function commanderCount(incidentId: string) {
  return prisma.participant.count({ where: { incidentId, role: 'COMMANDER' } });
}

describe('IC hands off (UC-7)', () => {
  it('TC-1.9-01 swaps the roles, writes COMMANDER_CHANGED and emits only participant.commander-changed', async () => {
    const res = await handoff(w.ic, w.inc.id, { userId: w.resp.id });
    expect(res.status).toBe(200);
    expect(res.body.commander).toMatchObject({ userId: w.resp.id, role: 'COMMANDER' });
    expect(res.body.formerCommander).toMatchObject({ userId: w.ic.id, role: 'RESPONDER' });
    expect(await commanderCount(w.inc.id)).toBe(1);
    expect(await timelineOf(w.inc.id, PEOPLE_TYPES)).toEqual([
      {
        type: 'COMMANDER_CHANGED',
        actorId: w.ic.id,
        details: {
          from: { id: w.ic.id, name: w.ic.name },
          to: { id: w.resp.id, name: w.resp.name },
          formerCommanderRole: 'RESPONDER',
        },
      },
    ]);
    const events = capture.withPrefix('participant.');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: 'participant.commander-changed',
      payload: {
        incidentId: w.inc.id,
        actorId: w.ic.id,
        fromUserId: w.ic.id,
        toUserId: w.resp.id,
        formerCommanderRole: 'RESPONDER',
      },
    });
    const rows = await prisma.participant.findMany({ where: { incidentId: w.inc.id } });
    const oldIc = rows.find((r) => r.userId === w.ic.id)!;
    const newIc = rows.find((r) => r.userId === w.resp.id)!;
    expect(oldIc.roleSince.getTime()).toBeGreaterThanOrEqual(oldIc.createdAt.getTime());
    expect(newIc.roleSince.getTime()).toBe(oldIc.roleSince.getTime());
  });

  it('TC-1.9-02 the former IC can ask to become Observer', async () => {
    const res = await handoff(w.ic, w.inc.id, { userId: w.resp.id, formerCommanderRole: 'OBSERVER' });
    expect(res.status).toBe(200);
    expect(res.body.formerCommander.role).toBe('OBSERVER');
  });

  it('TC-1.9-03 handing off to the Comms Lead lets the former IC take Comms Lead', async () => {
    await addParticipant(w.inc.id, w.cl.id, 'COMMS_LEAD', { addedById: w.ic.id });
    const res = await handoff(w.ic, w.inc.id, { userId: w.cl.id, formerCommanderRole: 'COMMS_LEAD' });
    expect(res.status).toBe(200);
    const roles = await rolesOf(w.inc.id);
    expect(roles.get(w.cl.id)).toBe('COMMANDER');
    expect(roles.get(w.ic.id)).toBe('COMMS_LEAD');
    expect(await prisma.participant.count({ where: { incidentId: w.inc.id, role: 'COMMS_LEAD' } })).toBe(1);
  });

  it('TC-1.9-04 COMMS_LEAD for the former IC while someone else holds it is 409 COMMS_LEAD_TAKEN', async () => {
    await addParticipant(w.inc.id, w.cl.id, 'COMMS_LEAD', { addedById: w.ic.id });
    const before = await rolesOf(w.inc.id);
    capture.clear();
    const res = await handoff(w.ic, w.inc.id, { userId: w.resp.id, formerCommanderRole: 'COMMS_LEAD' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('COMMS_LEAD_TAKEN');
    await expectNoSideEffects(w.inc.id, before);
  });

  it('TC-1.9-05 formerCommanderRole COMMANDER is 400', async () => {
    const res = await handoff(w.ic, w.inc.id, { userId: w.resp.id, formerCommanderRole: 'COMMANDER' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-1.9-06 a target who is not a participant is 404 PARTICIPANT_NOT_FOUND; an unknown user is 404 NOT_FOUND', async () => {
    const notParticipant = await handoff(w.ic, w.inc.id, { userId: w.outsider.id });
    expect(notParticipant.status).toBe(404);
    expect(notParticipant.body.error.code).toBe('PARTICIPANT_NOT_FOUND');
    const unknown = await handoff(w.ic, w.inc.id, { userId: UNKNOWN_ID });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('NOT_FOUND');
  });

  it('TC-1.9-07 a Responder and an outsider (Members) get 403', async () => {
    for (const caller of [w.resp, w.outsider]) {
      const res = await handoff(caller, w.inc.id, { userId: w.resp2.id });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('TC-1.9-08 a CLOSED incident is 409 INCIDENT_CLOSED', async () => {
    const res = await handoff(w.ic, w.closedInc.id, { userId: w.resp.id });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
  });

  it('TC-1.9-09 a deactivated target is 409 USER_INACTIVE', async () => {
    const res = await handoff(w.ic, w.inc.id, { userId: w.gone.id });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('USER_INACTIVE');
  });

  it('TC-1.9-10 handing off to yourself is 409 ALREADY_COMMANDER', async () => {
    const res = await handoff(w.ic, w.inc.id, { userId: w.ic.id });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_COMMANDER');
  });
});

describe('Admin reassigns (UC-7, PPL-7)', () => {
  it('TC-1.9-11 an Admin who is not IC reassigns to a participant: actorId differs from from.id', async () => {
    const res = await handoff(w.admin, w.inc.id, { userId: w.resp.id });
    expect(res.status).toBe(200);
    const entries = await timelineOf(w.inc.id, PEOPLE_TYPES);
    expect(entries.map((e) => e.type)).toEqual(['COMMANDER_CHANGED']);
    expect(entries[0]!.actorId).toBe(w.admin.id);
    expect((entries[0]!.details.from as { id: string }).id).toBe(w.ic.id);
    expect(entries[0]!.details).not.toHaveProperty('byAdmin');
  });

  it('TC-1.9-12 reassigning to a non-participant adds them: PARTICIPANT_ADDED then COMMANDER_CHANGED, one event', async () => {
    const res = await handoff(w.admin, w.inc.id, { userId: w.outsider.id });
    expect(res.status).toBe(200);
    expect(res.body.commander).toMatchObject({
      userId: w.outsider.id,
      role: 'COMMANDER',
      addedBy: { id: w.admin.id },
    });
    const entries = await timelineOf(w.inc.id, PEOPLE_TYPES);
    expect(entries.map((e) => e.type)).toEqual(['PARTICIPANT_ADDED', 'COMMANDER_CHANGED']);
    expect(entries[0]!.details).toEqual({
      user: { id: w.outsider.id, name: w.outsider.name },
      role: 'COMMANDER',
    });
    expect(capture.withPrefix('participant.').map((e) => e.event)).toEqual(['participant.commander-changed']);
  });

  it('TC-1.9-13 an Admin can reassign the incident to themself', async () => {
    const res = await handoff(w.admin, w.inc.id, { userId: w.admin.id });
    expect(res.status).toBe(200);
    expect((await rolesOf(w.inc.id)).get(w.admin.id)).toBe('COMMANDER');
  });

  it('TC-1.9-14 Admin: target already IC, inactive target, CLOSED incident', async () => {
    const already = await handoff(w.admin, w.inc.id, { userId: w.ic.id });
    expect(already.body.error.code).toBe('ALREADY_COMMANDER');
    const inactive = await handoff(w.admin, w.inc.id, { userId: w.inactive.id });
    expect(inactive.body.error.code).toBe('USER_INACTIVE');
    const closed = await handoff(w.admin, w.closedInc.id, { userId: w.resp.id });
    expect(closed.body.error.code).toBe('INCIDENT_CLOSED');
    for (const res of [already, inactive, closed]) expect(res.status).toBe(409);
  });

  it('TC-1.9-15 an Admin who is the IC follows the IC path: a non-participant target is 404', async () => {
    const adminIc = await prisma.participant.update({
      where: { incidentId_userId: { incidentId: w.inc.id, userId: w.ic.id } },
      data: { role: 'RESPONDER' },
    });
    expect(adminIc.role).toBe('RESPONDER');
    await prisma.participant.create({
      data: { incidentId: w.inc.id, userId: w.admin.id, role: 'COMMANDER', addedById: w.admin.id },
    });
    const res = await handoff(w.admin, w.inc.id, { userId: w.outsider.id });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PARTICIPANT_NOT_FOUND');
  });
});

describe('after a hand-off', () => {
  it('TC-1.9-16 a RESOLVED incident allows a hand-off', async () => {
    const res = await handoff(w.ic, w.resolvedInc.id, { userId: w.resp.id });
    expect(res.status).toBe(200);
  });

  it('TC-1.9-17 the incident detail and the list show the new commander', async () => {
    await handoff(w.ic, w.inc.id, { userId: w.resp.id });
    const agent = await loginAs(app, w.outsider);
    const detail = await agent.get(`${API}/incidents/${w.inc.id}`);
    expect(detail.body.commander.id).toBe(w.resp.id);
    const list = await agent.get(`${API}/incidents`);
    const item = list.body.items.find((i: { id: string }) => i.id === w.inc.id);
    expect(item.commander.id).toBe(w.resp.id);
  });

  it('TC-1.9-18 the former IC can leave afterwards', async () => {
    await handoff(w.ic, w.inc.id, { userId: w.resp.id });
    const agent = await loginAs(app, w.ic);
    const res = await agent.delete(`${API}/incidents/${w.inc.id}/participants/me`);
    expect(res.status).toBe(204);
  });

  it('TC-1.9-19 the new IC users.updated_at moved (lockActiveUser, P3)', async () => {
    const before = (await prisma.user.findUniqueOrThrow({ where: { id: w.resp.id } })).updatedAt;
    t.clock.advance(60_000);
    await new Promise((r) => setTimeout(r, 5));
    await handoff(w.ic, w.inc.id, { userId: w.resp.id });
    const after = (await prisma.user.findUniqueOrThrow({ where: { id: w.resp.id } })).updatedAt;
    expect(after.getTime()).toBeGreaterThan(before.getTime());
  });

  it('TC-1.9-20 the timeline endpoint shows COMMANDER_CHANGED with { from, to, formerCommanderRole } and no byAdmin', async () => {
    await handoff(w.ic, w.inc.id, { userId: w.resp.id });
    const agent = await loginAs(app, w.outsider);
    const res = await agent.get(`${API}/incidents/${w.inc.id}/timeline`);
    expect(res.status).toBe(200);
    const entry = res.body.items.find((i: { type: string }) => i.type === 'COMMANDER_CHANGED');
    expect(Object.keys(entry.details).sort()).toEqual(['formerCommanderRole', 'from', 'to']);
  });
});
