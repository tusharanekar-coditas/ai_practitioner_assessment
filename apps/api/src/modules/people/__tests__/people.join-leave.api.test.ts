import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, testPrisma, truncateAll } from '../../../../test/helpers/db';
import { addParticipant } from '../../../../test/helpers/incidents';
import type { PeopleWorld } from '../../../../test/helpers/people';
import { captureEvents, createPeopleWorld, rolesOf, timelineOf } from '../../../../test/helpers/people';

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
  t.logs.lines.length = 0;
});
afterAll(disconnect);

const join = async (user: PeopleWorld['ic'], incidentId: string, body: object) =>
  (await loginAs(app, user)).post(`${API}/incidents/${incidentId}/participants/me`).send(body);
const leave = async (user: PeopleWorld['ic'], incidentId: string) =>
  (await loginAs(app, user)).delete(`${API}/incidents/${incidentId}/participants/me`);

/** No Participant row changed, no people timeline entry, no people event. */
async function expectNoSideEffects(incidentId: string, before: Map<string, string>) {
  expect(await rolesOf(incidentId)).toEqual(before);
  expect(await timelineOf(incidentId, PEOPLE_TYPES)).toEqual([]);
  expect(capture.withPrefix('participant.')).toEqual([]);
}

describe('join (UC-1)', () => {
  it('TC-1.6-01 creates the row, one PARTICIPANT_JOINED entry and one participant.joined event', async () => {
    const res = await join(w.outsider, w.inc.id, { role: 'RESPONDER' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      userId: w.outsider.id,
      name: w.outsider.name,
      isActive: true,
      role: 'RESPONDER',
      addedBy: { id: w.outsider.id, name: w.outsider.name },
    });
    const entries = await timelineOf(w.inc.id, PEOPLE_TYPES);
    expect(entries).toEqual([
      {
        type: 'PARTICIPANT_JOINED',
        actorId: w.outsider.id,
        details: { user: { id: w.outsider.id, name: w.outsider.name }, role: 'RESPONDER' },
      },
    ]);
    const events = capture.withPrefix('participant.');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: 'participant.joined',
      payload: { incidentId: w.inc.id, actorId: w.outsider.id, userId: w.outsider.id, role: 'RESPONDER' },
    });
    expect(typeof events[0]!.payload.occurredAt).toBe('string');
  });

  it('TC-1.6-02 joining a RESOLVED incident as OBSERVER is allowed', async () => {
    const res = await join(w.outsider, w.resolvedInc.id, { role: 'OBSERVER' });
    expect(res.status).toBe(201);
    expect(res.body.role).toBe('OBSERVER');
  });

  it('TC-1.6-03 COMMANDER, COMMS_LEAD and a missing role are 400 with no side effects', async () => {
    const before = await rolesOf(w.inc.id);
    for (const body of [{ role: 'COMMANDER' }, { role: 'COMMS_LEAD' }, {}]) {
      const res = await join(w.outsider, w.inc.id, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    await expectNoSideEffects(w.inc.id, before);
  });

  it('TC-1.6-04 an unknown incident is 404', async () => {
    const res = await join(w.outsider, UNKNOWN_ID, { role: 'RESPONDER' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('TC-1.6-05 a CLOSED incident is 409 INCIDENT_CLOSED with no side effects', async () => {
    const before = await rolesOf(w.closedInc.id);
    const res = await join(w.outsider, w.closedInc.id, { role: 'RESPONDER' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
    await expectNoSideEffects(w.closedInc.id, before);
  });

  it('TC-1.6-06 a participant joining again is 409 ALREADY_PARTICIPANT with no side effects', async () => {
    const before = await rolesOf(w.inc.id);
    const res = await join(w.obs, w.inc.id, { role: 'RESPONDER' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_PARTICIPANT');
    await expectNoSideEffects(w.inc.id, before);
  });

  it('TC-1.6-07 a participant joining a CLOSED incident gets INCIDENT_CLOSED first (check order)', async () => {
    const res = await join(w.obs, w.closedInc.id, { role: 'RESPONDER' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
  });

  it('TC-1.6-08 a userId in the body is ignored: the row is for the caller only', async () => {
    const res = await join(w.outsider, w.inc.id, { role: 'RESPONDER', userId: w.resp2.id });
    expect(res.status).toBe(201);
    const rows = await prisma.participant.findMany({ where: { incidentId: w.inc.id } });
    expect(rows.find((r) => r.userId === w.outsider.id)?.addedById).toBe(w.outsider.id);
    expect(rows.find((r) => r.userId === w.resp2.id)?.addedById).not.toBe(w.outsider.id);
    expect(rows).toHaveLength(6);
  });
});

describe('leave (UC-5)', () => {
  it('TC-1.6-09 deletes the row, writes PARTICIPANT_LEFT with the role, emits participant.left', async () => {
    const res = await leave(w.resp, w.inc.id);
    expect(res.status).toBe(204);
    expect((await rolesOf(w.inc.id)).has(w.resp.id)).toBe(false);
    expect(await timelineOf(w.inc.id, PEOPLE_TYPES)).toEqual([
      {
        type: 'PARTICIPANT_LEFT',
        actorId: w.resp.id,
        details: { user: { id: w.resp.id, name: w.resp.name }, role: 'RESPONDER' },
      },
    ]);
    const events = capture.withPrefix('participant.');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: 'participant.left',
      payload: { incidentId: w.inc.id, actorId: w.resp.id, userId: w.resp.id, role: 'RESPONDER' },
    });
  });

  it('TC-1.6-10 a Comms Lead leaving is recorded with the role COMMS_LEAD', async () => {
    await addParticipant(w.inc.id, w.cl.id, 'COMMS_LEAD', { addedById: w.ic.id });
    expect((await leave(w.cl, w.inc.id)).status).toBe(204);
    const [entry] = await timelineOf(w.inc.id, ['PARTICIPANT_LEFT']);
    expect(entry!.details).toMatchObject({ role: 'COMMS_LEAD' });
  });

  it('TC-1.6-11 a non-participant leaving is 404 PARTICIPANT_NOT_FOUND', async () => {
    const res = await leave(w.outsider, w.inc.id);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PARTICIPANT_NOT_FOUND');
  });

  it('TC-1.6-12 the IC leaving is 409 COMMANDER_MUST_HAND_OFF with no side effects', async () => {
    const before = await rolesOf(w.inc.id);
    const res = await leave(w.ic, w.inc.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('COMMANDER_MUST_HAND_OFF');
    await expectNoSideEffects(w.inc.id, before);
  });

  it('TC-1.6-13 CLOSED incident: a participant gets 409 INCIDENT_CLOSED, a non-participant 404', async () => {
    const closed = await leave(w.resp, w.closedInc.id);
    expect(closed.status).toBe(409);
    expect(closed.body.error.code).toBe('INCIDENT_CLOSED');
    const missing = await leave(w.outsider, w.closedInc.id);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('PARTICIPANT_NOT_FOUND');
  });

  it('TC-1.6-14 DELETE /participants/<own id> behaves like /participants/me', async () => {
    const agent = await loginAs(app, w.resp);
    const res = await agent.delete(`${API}/incidents/${w.inc.id}/participants/${w.resp.id}`);
    expect(res.status).toBe(204);
    expect((await rolesOf(w.inc.id)).has(w.resp.id)).toBe(false);
    expect(capture.withPrefix('participant.').map((e) => e.event)).toEqual(['participant.left']);
  });

  it('TC-1.6-15 leaving and joining again creates a new row with new joinedAt and roleSince', async () => {
    const first = await prisma.participant.findUniqueOrThrow({
      where: { incidentId_userId: { incidentId: w.inc.id, userId: w.resp.id } },
    });
    t.clock.advance(60_000);
    expect((await leave(w.resp, w.inc.id)).status).toBe(204);
    t.clock.advance(60_000);
    const res = await join(w.resp, w.inc.id, { role: 'OBSERVER' });
    expect(res.status).toBe(201);
    const second = await prisma.participant.findUniqueOrThrow({
      where: { incidentId_userId: { incidentId: w.inc.id, userId: w.resp.id } },
    });
    expect(second.id).not.toBe(first.id);
    expect(second.createdAt.getTime()).toBeGreaterThan(first.createdAt.getTime());
    expect(second.roleSince.getTime()).toBeGreaterThan(first.roleSince.getTime());
  });

  it('TC-1.6-16 a successful join and leave log an info line with actor, incident and target', async () => {
    await join(w.outsider, w.inc.id, { role: 'RESPONDER' });
    await leave(w.resp, w.inc.id);
    const records = t.logs.records();
    expect(records).toContainEqual(
      expect.objectContaining({
        event: 'participant.joined',
        actorId: w.outsider.id,
        incidentId: w.inc.id,
        targetUserId: w.outsider.id,
        level: 30,
      }),
    );
    expect(records).toContainEqual(
      expect.objectContaining({
        event: 'participant.left',
        actorId: w.resp.id,
        incidentId: w.inc.id,
        targetUserId: w.resp.id,
      }),
    );
  });
});
