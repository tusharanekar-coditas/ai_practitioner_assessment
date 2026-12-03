import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { addParticipant } from '../../../../test/helpers/incidents';
import type { PeopleWorld } from '../../../../test/helpers/people';
import { captureEvents, createPeopleWorld, rolesOf, timelineOf } from '../../../../test/helpers/people';
import type { TestUser } from '../../../../test/helpers/users';

const t = createTestApp();
const { app, eventBus } = t;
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

const add = async (user: TestUser, incidentId: string, body: object) =>
  (await loginAs(app, user)).post(`${API}/incidents/${incidentId}/participants`).send(body);
const remove = async (user: TestUser, incidentId: string, userId: string) =>
  (await loginAs(app, user)).delete(`${API}/incidents/${incidentId}/participants/${userId}`);

async function expectNoSideEffects(incidentId: string, before: Map<string, string>) {
  expect(await rolesOf(incidentId)).toEqual(before);
  expect(await timelineOf(incidentId, PEOPLE_TYPES)).toEqual([]);
  expect(capture.withPrefix('participant.')).toEqual([]);
}

describe('IC adds a user (UC-2)', () => {
  it('TC-1.7-01 creates the row with addedBy = IC, PARTICIPANT_ADDED and participant.added', async () => {
    const res = await add(w.ic, w.inc.id, { userId: w.outsider.id, role: 'RESPONDER' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      userId: w.outsider.id,
      role: 'RESPONDER',
      addedBy: { id: w.ic.id, name: w.ic.name },
    });
    expect(await timelineOf(w.inc.id, PEOPLE_TYPES)).toEqual([
      {
        type: 'PARTICIPANT_ADDED',
        actorId: w.ic.id,
        details: { user: { id: w.outsider.id, name: w.outsider.name }, role: 'RESPONDER' },
      },
    ]);
    const events = capture.withPrefix('participant.');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: 'participant.added',
      payload: { incidentId: w.inc.id, actorId: w.ic.id, userId: w.outsider.id, role: 'RESPONDER' },
    });
  });

  it('TC-1.7-02 adds a Comms Lead when none is held', async () => {
    const res = await add(w.ic, w.inc.id, { userId: w.outsider.id, role: 'COMMS_LEAD' });
    expect(res.status).toBe(201);
    expect(res.body.role).toBe('COMMS_LEAD');
  });

  it('TC-1.7-03 role COMMANDER is 400 with no side effects', async () => {
    const before = await rolesOf(w.inc.id);
    const res = await add(w.ic, w.inc.id, { userId: w.outsider.id, role: 'COMMANDER' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    await expectNoSideEffects(w.inc.id, before);
  });

  it('TC-1.7-04 an unknown user is 404 NOT_FOUND', async () => {
    const res = await add(w.ic, w.inc.id, { userId: UNKNOWN_ID, role: 'RESPONDER' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('TC-1.7-05 a Responder, a Comms Lead and an Admin who is not IC get 403 with no side effects', async () => {
    await addParticipant(w.inc.id, w.cl.id, 'COMMS_LEAD', { addedById: w.ic.id });
    const before = await rolesOf(w.inc.id);
    capture.clear();
    for (const caller of [w.resp, w.cl, w.admin]) {
      const res = await add(caller, w.inc.id, { userId: w.outsider.id, role: 'OBSERVER' });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    expect(await rolesOf(w.inc.id)).toEqual(before);
    expect(capture.withPrefix('participant.')).toEqual([]);
  });

  it('TC-1.7-06 a CLOSED incident is 409 INCIDENT_CLOSED', async () => {
    const before = await rolesOf(w.closedInc.id);
    const res = await add(w.ic, w.closedInc.id, { userId: w.outsider.id, role: 'RESPONDER' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
    await expectNoSideEffects(w.closedInc.id, before);
  });

  it('TC-1.7-07 a deactivated user is 409 USER_INACTIVE', async () => {
    const res = await add(w.ic, w.inc.id, { userId: w.inactive.id, role: 'RESPONDER' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('USER_INACTIVE');
  });

  it('TC-1.7-08 a user who is already a participant is 409 ALREADY_PARTICIPANT', async () => {
    const res = await add(w.ic, w.inc.id, { userId: w.obs.id, role: 'RESPONDER' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_PARTICIPANT');
  });

  it('TC-1.7-09 a second Comms Lead is 409 COMMS_LEAD_TAKEN', async () => {
    await addParticipant(w.inc.id, w.cl.id, 'COMMS_LEAD', { addedById: w.ic.id });
    const res = await add(w.ic, w.inc.id, { userId: w.outsider.id, role: 'COMMS_LEAD' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('COMMS_LEAD_TAKEN');
  });

  it('TC-1.7-10 check order: 403 before USER_INACTIVE, INCIDENT_CLOSED before USER_INACTIVE, 404 first', async () => {
    const forbidden = await add(w.resp, w.inc.id, { userId: w.inactive.id, role: 'RESPONDER' });
    expect(forbidden.status).toBe(403);
    const closed = await add(w.ic, w.closedInc.id, { userId: w.inactive.id, role: 'RESPONDER' });
    expect(closed.body.error.code).toBe('INCIDENT_CLOSED');
    const unknown = await add(w.resp, w.inc.id, { userId: UNKNOWN_ID, role: 'RESPONDER' });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('NOT_FOUND');
  });
});

describe('IC removes a participant (UC-6)', () => {
  it('TC-1.7-11 deletes the row, writes PARTICIPANT_REMOVED, emits participant.removed', async () => {
    const res = await remove(w.ic, w.inc.id, w.resp.id);
    expect(res.status).toBe(204);
    expect((await rolesOf(w.inc.id)).has(w.resp.id)).toBe(false);
    expect(await timelineOf(w.inc.id, PEOPLE_TYPES)).toEqual([
      {
        type: 'PARTICIPANT_REMOVED',
        actorId: w.ic.id,
        details: { user: { id: w.resp.id, name: w.resp.name }, role: 'RESPONDER' },
      },
    ]);
    const events = capture.withPrefix('participant.');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: 'participant.removed',
      payload: { incidentId: w.inc.id, actorId: w.ic.id, userId: w.resp.id, role: 'RESPONDER' },
    });
  });

  it('TC-1.7-12 a deactivated participant can be removed', async () => {
    const res = await remove(w.ic, w.inc.id, w.gone.id);
    expect(res.status).toBe(204);
    expect((await rolesOf(w.inc.id)).has(w.gone.id)).toBe(false);
  });

  it('TC-1.7-13 a non-participant is 404 PARTICIPANT_NOT_FOUND', async () => {
    const res = await remove(w.ic, w.inc.id, w.outsider.id);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PARTICIPANT_NOT_FOUND');
  });

  it('TC-1.7-14 a Responder and an Admin who is not IC get 403', async () => {
    for (const caller of [w.resp, w.admin]) {
      const res = await remove(caller, w.inc.id, w.obs.id);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('TC-1.7-15 a CLOSED incident is 409 INCIDENT_CLOSED', async () => {
    const res = await remove(w.ic, w.closedInc.id, w.resp.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
  });

  it('TC-1.7-16 the IC removing themself takes the self path: 409 COMMANDER_MUST_HAND_OFF', async () => {
    const before = await rolesOf(w.inc.id);
    const res = await remove(w.ic, w.inc.id, w.ic.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('COMMANDER_MUST_HAND_OFF');
    await expectNoSideEffects(w.inc.id, before);
  });
});

const patch = async (user: TestUser, incidentId: string, userId: string, body: object) =>
  (await loginAs(app, user)).patch(`${API}/incidents/${incidentId}/participants/${userId}`).send(body);

describe('change role (UC-3, UC-4)', () => {
  it('TC-1.8-01 the IC sets a Responder to COMMS_LEAD: row, roleSince, entry and event', async () => {
    const res = await patch(w.ic, w.inc.id, w.resp.id, { role: 'COMMS_LEAD' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ userId: w.resp.id, role: 'COMMS_LEAD' });
    expect(new Date(res.body.roleSince).getTime()).toBeGreaterThan(new Date(res.body.joinedAt).getTime() - 1);
    expect(await timelineOf(w.inc.id, PEOPLE_TYPES)).toEqual([
      {
        type: 'PARTICIPANT_ROLE_CHANGED',
        actorId: w.ic.id,
        details: { user: { id: w.resp.id, name: w.resp.name }, from: 'RESPONDER', to: 'COMMS_LEAD' },
      },
    ]);
    const events = capture.withPrefix('participant.');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: 'participant.role-changed',
      payload: {
        incidentId: w.inc.id,
        actorId: w.ic.id,
        userId: w.resp.id,
        from: 'RESPONDER',
        to: 'COMMS_LEAD',
      },
    });
  });

  it('TC-1.8-02 the role a participant already holds is a no-op: 200, roleSince unchanged, nothing written', async () => {
    const before = await rolesOf(w.inc.id);
    const res = await patch(w.ic, w.inc.id, w.obs.id, { role: 'OBSERVER' });
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('OBSERVER');
    await expectNoSideEffects(w.inc.id, before);
  });

  it('TC-1.8-03 role COMMANDER is 400', async () => {
    const res = await patch(w.ic, w.inc.id, w.resp.id, { role: 'COMMANDER' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-1.8-04 a target who is not a participant is 404 PARTICIPANT_NOT_FOUND', async () => {
    const res = await patch(w.ic, w.inc.id, w.outsider.id, { role: 'RESPONDER' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PARTICIPANT_NOT_FOUND');
  });

  it('TC-1.8-05 an Observer and an Admin who is not IC cannot change someone else: 403', async () => {
    for (const caller of [w.obs, w.admin]) {
      const res = await patch(caller, w.inc.id, w.resp.id, { role: 'OBSERVER' });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('TC-1.8-06 the IC changing their own role is 409 COMMANDER_MUST_HAND_OFF, Comms Lead included (P8)', async () => {
    const before = await rolesOf(w.inc.id);
    for (const role of ['RESPONDER', 'COMMS_LEAD']) {
      const res = await patch(w.ic, w.inc.id, w.ic.id, { role });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('COMMANDER_MUST_HAND_OFF');
    }
    await expectNoSideEffects(w.inc.id, before);
  });

  it('TC-1.8-07 a deactivated participant cannot get a new role: 409 USER_INACTIVE', async () => {
    const res = await patch(w.ic, w.inc.id, w.gone.id, { role: 'OBSERVER' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('USER_INACTIVE');
  });

  it('TC-1.8-08 COMMS_LEAD while someone holds it is 409 COMMS_LEAD_TAKEN', async () => {
    await addParticipant(w.inc.id, w.cl.id, 'COMMS_LEAD', { addedById: w.ic.id });
    const res = await patch(w.ic, w.inc.id, w.resp.id, { role: 'COMMS_LEAD' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('COMMS_LEAD_TAKEN');
  });

  it('TC-1.8-09 a CLOSED incident is 409 INCIDENT_CLOSED', async () => {
    const res = await patch(w.ic, w.closedInc.id, w.resp.id, { role: 'OBSERVER' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
  });

  it('TC-1.8-10 a participant switches themself between Responder and Observer; the entry names them', async () => {
    const down = await patch(w.resp, w.inc.id, w.resp.id, { role: 'OBSERVER' });
    expect(down.status).toBe(200);
    const up = await patch(w.obs, w.inc.id, w.obs.id, { role: 'RESPONDER' });
    expect(up.status).toBe(200);
    const entries = await timelineOf(w.inc.id, ['PARTICIPANT_ROLE_CHANGED']);
    expect(entries.map((e) => e.actorId)).toEqual([w.resp.id, w.obs.id]);
  });

  it('TC-1.8-11 a Comms Lead steps down, which frees the slot for the IC to fill', async () => {
    await addParticipant(w.inc.id, w.cl.id, 'COMMS_LEAD', { addedById: w.ic.id });
    const down = await patch(w.cl, w.inc.id, w.cl.id, { role: 'RESPONDER' });
    expect(down.status).toBe(200);
    const next = await patch(w.ic, w.inc.id, w.resp2.id, { role: 'COMMS_LEAD' });
    expect(next.status).toBe(200);
  });

  it('TC-1.8-12 nobody promotes themself to COMMS_LEAD: 403', async () => {
    const res = await patch(w.resp, w.inc.id, w.resp.id, { role: 'COMMS_LEAD' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('TC-1.8-13 a non-participant changing their own role is 404 PARTICIPANT_NOT_FOUND', async () => {
    const res = await patch(w.outsider, w.inc.id, w.outsider.id, { role: 'RESPONDER' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PARTICIPANT_NOT_FOUND');
  });

  it('TC-1.8-14 check order: a non-participant target is 404 before the 403 of a non-IC caller', async () => {
    const res = await patch(w.obs, w.inc.id, w.outsider.id, { role: 'RESPONDER' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PARTICIPANT_NOT_FOUND');
  });
});
