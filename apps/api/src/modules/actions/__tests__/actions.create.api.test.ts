import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { ActionsWorld } from '../../../../test/helpers/actions';
import {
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

const post = async (user: TestUser, incidentId: string, body: Record<string, unknown>) =>
  (await loginAs(app, user)).post(`${API}/incidents/${incidentId}/action-items`).send(body);

describe('POST /incidents/:incidentId/action-items (T-2.4)', () => {
  it('TC-2.4-01 a Responder creates a mitigation: 201, one entry, one event', async () => {
    const res = await post(w.resp, w.inc.id, {
      title: 'Roll back deploy',
      type: 'MITIGATION',
      ownerId: w.resp2.id,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      title: 'Roll back deploy',
      type: 'MITIGATION',
      status: 'OPEN',
      postmortemId: null,
      endedAt: null,
      dueDate: null,
      description: null,
      createdBy: { id: w.resp.id, name: w.resp.name },
      owner: { id: w.resp2.id, name: w.resp2.name, isActive: true },
      incident: { id: w.inc.id, number: w.inc.number, status: 'INVESTIGATING' },
      permissions: { canChangeStatus: false, canEdit: false },
    });
    const details = await expectOneEntry(w.inc.id, 'ACTION_CREATED', w.resp.id);
    expect(details).toEqual({
      actionItemId: res.body.id,
      title: 'Roll back deploy',
      type: 'MITIGATION',
      owner: { id: w.resp2.id, name: w.resp2.name },
      dueDate: null,
      postmortemId: null,
    });
    const created = capture.events.filter((e) => e.event === 'action.created');
    expect(created).toHaveLength(1);
    expect(created[0]!.payload).toMatchObject({
      incidentId: w.inc.id,
      actorId: w.resp.id,
      actionId: res.body.id,
      ownerId: w.resp2.id,
      type: 'MITIGATION',
      status: 'OPEN',
    });
    expectNoFreeText(created[0]!.payload);
    expect(typeof created[0]!.payload.occurredAt).toBe('string');
  });

  it('TC-2.4-02 the IC and the Comms Lead may create too', async () => {
    for (const user of [w.ic, w.cl]) {
      const res = await post(user, w.inc.id, {
        title: `By ${user.name}`,
        type: 'MITIGATION',
        ownerId: w.resp.id,
      });
      expect(res.status, user.name).toBe(201);
    }
  });

  it('TC-2.4-03 a follow-up with a due date and description keeps the date as YYYY-MM-DD', async () => {
    const res = await post(w.ic, w.inc.id, {
      title: 'Add alert',
      type: 'FOLLOW_UP',
      ownerId: w.resp.id,
      dueDate: '2026-12-20',
      description: '  Add a latency alert  ',
    });
    expect(res.status).toBe(201);
    expect(res.body.type).toBe('FOLLOW_UP');
    expect(res.body.dueDate).toBe('2026-12-20');
    expect(res.body.description).toBe('Add a latency alert');
    const details = await expectOneEntry(w.inc.id, 'ACTION_CREATED', w.ic.id);
    expect(details.dueDate).toBe('2026-12-20');
    expect(JSON.stringify(details)).not.toContain('latency alert');
  });

  it('TC-2.4-04 an Observer is refused with the required roles in details, and nothing is written', async () => {
    const before = await sideEffectSnapshot(capture);
    const res = await post(w.obs, w.inc.id, { title: 'x', type: 'MITIGATION', ownerId: w.resp.id });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(res.body.error.details).toEqual({
      requiredRoles: ['COMMANDER', 'COMMS_LEAD', 'RESPONDER'],
      actualRole: 'OBSERVER',
    });
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.4-05 a non-participant and an Admin who is not a participant are refused (no Admin bypass)', async () => {
    const before = await sideEffectSnapshot(capture);
    for (const user of [w.outsider, w.admin]) {
      const res = await post(user, w.inc.id, { title: 'x', type: 'MITIGATION', ownerId: w.resp.id });
      expect(res.status, user.name).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.4-06 an unknown incident is 404', async () => {
    const res = await post(w.resp, randomUUID(), { title: 'x', type: 'MITIGATION', ownerId: w.resp.id });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('TC-2.4-07 a Closed incident is 409 INCIDENT_CLOSED and nothing is written', async () => {
    const before = await sideEffectSnapshot(capture);
    const res = await post(w.resp, w.closedInc.id, { title: 'x', type: 'FOLLOW_UP', ownerId: w.resp.id });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.4-08 an unknown or deactivated owner is 400 INVALID_OWNER with the owner id', async () => {
    const before = await sideEffectSnapshot(capture);
    for (const ownerId of [randomUUID(), w.inactive.id]) {
      const res = await post(w.resp, w.inc.id, { title: 'x', type: 'MITIGATION', ownerId });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_OWNER');
      expect(res.body.error.details).toEqual({ ownerId });
    }
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.4-09 an owner who is not a participant is accepted and is not added as a participant', async () => {
    const res = await post(w.resp, w.inc.id, { title: 'x', type: 'MITIGATION', ownerId: w.outsider.id });
    expect(res.status).toBe(201);
    expect(res.body.owner.id).toBe(w.outsider.id);
    expect(await prisma.participant.count({ where: { incidentId: w.inc.id, userId: w.outsider.id } })).toBe(
      0,
    );
  });

  it('TC-2.4-10 a past due date is allowed', async () => {
    const res = await post(w.resp, w.inc.id, {
      title: 'x',
      type: 'MITIGATION',
      ownerId: w.resp.id,
      dueDate: '2026-11-01',
    });
    expect(res.status).toBe(201);
    expect(res.body.dueDate).toBe('2026-11-01');
  });

  it('TC-2.4-16 a Resolved incident still takes new actions', async () => {
    const res = await post(w.resp, w.resolvedInc.id, { title: 'x', type: 'FOLLOW_UP', ownerId: w.resp.id });
    expect(res.status).toBe(201);
  });
});

describe('POST /incidents/:incidentId/action-items check order (C1, AC-R20)', () => {
  it('TC-2.4-11 403 comes before 400 INVALID_OWNER and 409 INCIDENT_CLOSED', async () => {
    const res = await post(w.obs, w.closedInc.id, { title: 'x', type: 'MITIGATION', ownerId: w.inactive.id });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('TC-2.4-12 400 INVALID_OWNER comes before 409 INCIDENT_CLOSED', async () => {
    const res = await post(w.resp, w.closedInc.id, {
      title: 'x',
      type: 'MITIGATION',
      ownerId: w.inactive.id,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_OWNER');
  });

  it('TC-2.4-13 404 comes before 403', async () => {
    const res = await post(w.obs, randomUUID(), { title: 'x', type: 'MITIGATION', ownerId: w.resp.id });
    expect(res.status).toBe(404);
  });

  it('TC-2.4-14 400 VALIDATION_ERROR comes before everything else', async () => {
    const res = await post(w.outsider, randomUUID(), { title: 'x', ownerId: w.resp.id });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-2.4-15 a body with postmortemId or status is 400 VALIDATION_ERROR', async () => {
    const base = { title: 'x', type: 'MITIGATION', ownerId: w.resp.id };
    for (const extra of [{ postmortemId: randomUUID() }, { status: 'DONE' }]) {
      const res = await post(w.resp, w.inc.id, { ...base, ...extra });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });
});
