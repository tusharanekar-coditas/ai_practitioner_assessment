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
import { captureEvents } from '../../../../test/helpers/people';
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

const patch = async (user: TestUser, actionId: string, body: Record<string, unknown>) =>
  (await loginAs(app, user)).patch(`${API}/action-items/${actionId}`).send(body);

const updatedEvents = () => capture.events.filter((e) => e.event === 'action.updated');

describe('PATCH /action-items/:id (T-2.6)', () => {
  it('TC-2.6-01 the owner changes title and due date: one entry listing both, one event', async () => {
    const res = await patch(w.resp, w.mit.id, { title: 'New', dueDate: '2026-12-05' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ title: 'New', dueDate: '2026-12-05' });
    const details = await expectOneEntry(w.inc.id, 'ACTION_UPDATED', w.resp.id);
    expect(details).toEqual({
      actionItemId: w.mit.id,
      title: 'New',
      changes: {
        title: { from: 'Roll back the deploy', to: 'New' },
        dueDate: { from: null, to: '2026-12-05' },
      },
    });
    expect(updatedEvents()).toHaveLength(1);
    expect(updatedEvents()[0]!.payload).toMatchObject({ actionId: w.mit.id, fields: ['title', 'dueDate'] });
    expectNoFreeText(updatedEvents()[0]!.payload);
  });

  it('TC-2.6-02 the IC reassigns to a non-participant: owner snapshots in the entry, ownerId in the event', async () => {
    const res = await patch(w.ic, w.mit.id, { ownerId: w.outsider.id });
    expect(res.status).toBe(200);
    expect(res.body.owner.id).toBe(w.outsider.id);
    const details = await expectOneEntry(w.inc.id, 'ACTION_UPDATED', w.ic.id);
    expect(details.changes).toEqual({
      owner: {
        from: { id: w.resp.id, name: w.resp.name },
        to: { id: w.outsider.id, name: w.outsider.name },
      },
    });
    expect(updatedEvents()[0]!.payload).toMatchObject({ ownerId: w.outsider.id, fields: ['ownerId'] });
    expect(await prisma.participant.count({ where: { incidentId: w.inc.id, userId: w.outsider.id } })).toBe(
      0,
    );
  });

  it('TC-2.6-03 reassigning to a deactivated or unknown user is 400 INVALID_OWNER', async () => {
    const before = await sideEffectSnapshot(capture);
    for (const ownerId of [w.inactive.id, randomUUID()]) {
      const res = await patch(w.ic, w.mit.id, { ownerId });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_OWNER');
    }
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.6-04 keeping a deactivated owner is not a change, so no INVALID_OWNER', async () => {
    await prisma.user.update({ where: { id: w.resp.id }, data: { isActive: false } });
    const res = await patch(w.ic, w.mit.id, { ownerId: w.resp.id, title: 'X' });
    expect(res.status).toBe(200);
    const details = await expectOneEntry(w.inc.id, 'ACTION_UPDATED', w.ic.id);
    expect(Object.keys(details.changes as object)).toEqual(['title']);
  });

  it('TC-2.6-05 a description change is { changed: true } and the text is in neither entry nor event', async () => {
    const res = await patch(w.resp, w.mit.id, { description: 'secret text' });
    expect(res.status).toBe(200);
    expect(res.body.description).toBe('secret text');
    const details = await expectOneEntry(w.inc.id, 'ACTION_UPDATED', w.resp.id);
    expect(details.changes).toEqual({ description: { changed: true } });
    expect(JSON.stringify(details)).not.toContain('secret text');
    expect(JSON.stringify(updatedEvents()[0]!.payload)).not.toContain('secret text');
  });

  it('TC-2.6-06 dueDate null clears the due date', async () => {
    const dated = await createAction({ incident: w.inc, owner: w.resp, dueDate: '2026-12-10' });
    const res = await patch(w.resp, dated.id, { dueDate: null });
    expect(res.status).toBe(200);
    expect(res.body.dueDate).toBeNull();
    const details = await expectOneEntry(w.inc.id, 'ACTION_UPDATED', w.resp.id);
    expect(details.changes).toEqual({ dueDate: { from: '2026-12-10', to: null } });
  });

  it('TC-2.6-07 a Responder who is not the owner, the Comms Lead, an Observer and an Admin are refused', async () => {
    const before = await sideEffectSnapshot(capture);
    for (const user of [w.resp2, w.cl, w.obs, w.admin]) {
      const res = await patch(user, w.mit.id, { title: 'Nope' });
      expect(res.status, user.name).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.6-08 any edit on a Closed incident is 409 INCIDENT_CLOSED, for both types', async () => {
    const before = await sideEffectSnapshot(capture);
    for (const id of [w.fu.id, w.closedMit.id]) {
      const res = await patch(w.ic, id, { title: 'Late' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INCIDENT_CLOSED');
    }
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.6-09 status, type, postmortemId and incidentId in the body are 400 VALIDATION_ERROR', async () => {
    for (const body of [
      { status: 'DONE' },
      { type: 'FOLLOW_UP' },
      { postmortemId: randomUUID() },
      { incidentId: w.resolvedInc.id },
    ]) {
      const res = await patch(w.resp, w.mit.id, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('TC-2.6-10 an empty body and the same values are 200 no-ops: nothing written', async () => {
    const before = await sideEffectSnapshot(capture);
    expect((await patch(w.resp, w.mit.id, {})).status).toBe(200);
    const same = await patch(w.resp, w.mit.id, {
      title: ' Roll back the deploy ',
      ownerId: w.resp.id,
      description: '   ',
      dueDate: null,
    });
    expect(same.status).toBe(200);
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.6-11 a DONE action can still be edited', async () => {
    const done = await createAction({ incident: w.inc, owner: w.resp, status: 'DONE' });
    const res = await patch(w.resp, done.id, { title: 'Renamed' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('DONE');
    expect(res.body.title).toBe('Renamed');
  });

  it('an unknown action is 404', async () => {
    const res = await patch(w.resp, randomUUID(), { title: 'x' });
    expect(res.status).toBe(404);
  });

  it('TC-2.6-15 after a reassign the old owner is refused and the new owner may edit', async () => {
    expect((await patch(w.ic, w.mit.id, { ownerId: w.resp2.id })).status).toBe(200);
    const old = await patch(w.resp, w.mit.id, { title: 'Old owner' });
    expect(old.status).toBe(403);
    const fresh = await patch(w.resp2, w.mit.id, { title: 'New owner' });
    expect(fresh.status).toBe(200);
  });
});

describe('PATCH /action-items/:id check order (C1, AC-R20)', () => {
  it('TC-2.6-12 403 comes before 400 INVALID_OWNER', async () => {
    const res = await patch(w.obs, w.fu.id, { ownerId: w.inactive.id });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('TC-2.6-13 400 INVALID_OWNER comes before 409 INCIDENT_CLOSED', async () => {
    const res = await patch(w.ic, w.fu.id, { ownerId: w.inactive.id });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_OWNER');
  });

  it('TC-2.6-14 the Closed rule comes before the no-op check', async () => {
    const res = await patch(w.ic, w.fu.id, {});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
  });
});
