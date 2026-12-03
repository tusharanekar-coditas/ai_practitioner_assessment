import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { ActionsWorld } from '../../../../test/helpers/actions';
import {
  createAction,
  createActionsWorld,
  expectNoFreeText,
  expectOneEntry,
  sideEffectSnapshot,
} from '../../../../test/helpers/actions';
import { createFakeClock, createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { captureEvents, timelineOf } from '../../../../test/helpers/people';
import type { TestUser } from '../../../../test/helpers/users';

const NOW = new Date('2026-12-03T10:00:00Z');
const t = createTestApp({ clock: createFakeClock(NOW) });
const { app, prisma, eventBus } = t;
const capture = captureEvents(eventBus);

let w: ActionsWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createActionsWorld();
  capture.clear();
});
afterAll(disconnect);

const setStatus = async (user: TestUser, actionId: string, status: string) =>
  (await loginAs(app, user)).post(`${API}/action-items/${actionId}/status`).send({ status });

const row = (id: string) => prisma.actionItem.findUniqueOrThrow({ where: { id } });
const updatedEvents = () => capture.events.filter((e) => e.event === 'action.updated');

describe('POST /action-items/:id/status (T-2.5)', () => {
  it('TC-2.5-01 the owner starts work: 200, one entry, one event', async () => {
    const res = await setStatus(w.resp, w.mit.id, 'IN_PROGRESS');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('IN_PROGRESS');
    expect(res.body.permissions).toEqual({ canChangeStatus: true, canEdit: true });
    const details = await expectOneEntry(w.inc.id, 'ACTION_UPDATED', w.resp.id);
    expect(details).toEqual({
      actionItemId: w.mit.id,
      title: 'Roll back the deploy',
      changes: { status: { from: 'OPEN', to: 'IN_PROGRESS' } },
    });
    expect(updatedEvents()).toHaveLength(1);
    expect(updatedEvents()[0]!.payload).toMatchObject({
      incidentId: w.inc.id,
      actorId: w.resp.id,
      actionId: w.mit.id,
      ownerId: w.resp.id,
      type: 'MITIGATION',
      status: 'IN_PROGRESS',
      fields: ['status'],
    });
    expectNoFreeText(updatedEvents()[0]!.payload);
  });

  it('TC-2.5-02 the IC (not the owner) marks it done and endedAt is the clock time', async () => {
    const res = await setStatus(w.ic, w.mit.id, 'DONE');
    expect(res.status).toBe(200);
    expect(res.body.endedAt).toBe(NOW.toISOString());
    expect((await row(w.mit.id)).endedAt?.toISOString()).toBe(NOW.toISOString());
    expect(res.body.permissions).toEqual({ canChangeStatus: true, canEdit: true });
  });

  it('TC-2.5-03 a Responder who is not the owner, the Comms Lead, an Observer and an Admin are refused', async () => {
    const before = await sideEffectSnapshot(capture);
    for (const user of [w.resp2, w.cl, w.obs, w.admin]) {
      const res = await setStatus(user, w.mit.id, 'DONE');
      expect(res.status, user.name).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.5-04 DONE to CANCELLED is 409 INVALID_TRANSITION with the allowed statuses', async () => {
    const done = await createAction({ incident: w.inc, owner: w.resp, status: 'DONE' });
    const before = await sideEffectSnapshot(capture);
    const res = await setStatus(w.resp, done.id, 'CANCELLED');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
    expect(res.body.error.details).toEqual({ from: 'DONE', to: 'CANCELLED', allowed: ['OPEN'] });
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.5-05 a reopen clears endedAt', async () => {
    const done = await createAction({ incident: w.inc, owner: w.resp, status: 'DONE' });
    const res = await setStatus(w.resp, done.id, 'OPEN');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('OPEN');
    expect(res.body.endedAt).toBeNull();
    expect((await row(done.id)).endedAt).toBeNull();
  });

  it('TC-2.5-06 step back and the OPEN to DONE shortcut are allowed', async () => {
    const progress = await createAction({ incident: w.inc, owner: w.resp, status: 'IN_PROGRESS' });
    expect((await setStatus(w.resp, progress.id, 'OPEN')).status).toBe(200);
    expect((await setStatus(w.resp, progress.id, 'DONE')).status).toBe(200);
  });

  it('TC-2.5-07 the same status is a 200 no-op: no entry, no event, updatedAt unchanged', async () => {
    const before = await sideEffectSnapshot(capture);
    const res = await setStatus(w.resp, w.mit.id, 'OPEN');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('OPEN');
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.5-08 a MITIGATION on a Closed incident is 409 INCIDENT_CLOSED', async () => {
    const before = await sideEffectSnapshot(capture);
    const res = await setStatus(w.resp, w.closedMit.id, 'DONE');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.5-09 a FOLLOW_UP on a Closed incident can be done and reopened, each with an entry and an event', async () => {
    const first = await setStatus(w.resp, w.fu.id, 'DONE');
    expect(first.status).toBe(200);
    const second = await setStatus(w.resp, w.fu.id, 'OPEN');
    expect(second.status).toBe(200);
    expect(await timelineOf(w.closedInc.id, ['ACTION_UPDATED'])).toHaveLength(2);
    expect(updatedEvents()).toHaveLength(2);
    // The follow-up row keeps the closed incident's refs.
    expect(second.body.incident).toMatchObject({ id: w.closedInc.id, status: 'CLOSED' });
    expect(second.body.permissions).toEqual({ canChangeStatus: true, canEdit: false });
  });

  it('TC-2.5-10 the IC at close time can cancel a follow-up of the Closed incident', async () => {
    const res = await setStatus(w.ic, w.fu.id, 'CANCELLED');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('CANCELLED');
  });

  it('TC-2.5-11 an owner who left the incident can still change the status', async () => {
    await prisma.participant.delete({
      where: { incidentId_userId: { incidentId: w.inc.id, userId: w.resp.id } },
    });
    const res = await setStatus(w.resp, w.mit.id, 'IN_PROGRESS');
    expect(res.status).toBe(200);
  });

  it('TC-2.5-12 an unknown action is 404', async () => {
    const res = await setStatus(w.resp, randomUUID(), 'DONE');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('an unknown status value is 400 VALIDATION_ERROR', async () => {
    const res = await setStatus(w.resp, w.mit.id, 'FINISHED');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-2.5-16 a deactivated owner does not block the IC, and the view shows isActive false', async () => {
    await prisma.user.update({ where: { id: w.resp.id }, data: { isActive: false } });
    const res = await setStatus(w.ic, w.mit.id, 'CANCELLED');
    expect(res.status).toBe(200);
    expect(res.body.owner).toMatchObject({ id: w.resp.id, isActive: false });
    expect(res.body.status).toBe('CANCELLED');
  });
});

describe('POST /action-items/:id/status check order (C1, AC-R20)', () => {
  it('TC-2.5-13 403 comes before the Closed rule and the transition rule', async () => {
    const res = await setStatus(w.obs, w.closedMit.id, 'CANCELLED');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('TC-2.5-14 the Closed rule comes before the no-op check', async () => {
    const res = await setStatus(w.resp, w.closedMit.id, 'IN_PROGRESS');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
  });

  it('TC-2.5-15 a same-status request on a Closed FOLLOW_UP is a 200 no-op', async () => {
    const before = await sideEffectSnapshot(capture);
    const res = await setStatus(w.resp, w.fu.id, 'OPEN');
    expect(res.status).toBe(200);
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('an invalid transition on a Closed MITIGATION is 409 INCIDENT_CLOSED first', async () => {
    const closedDone = await createAction({ incident: w.closedInc, owner: w.resp, status: 'DONE' });
    const res = await setStatus(w.resp, closedDone.id, 'CANCELLED');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
  });
});
