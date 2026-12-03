import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { ActionsWorld } from '../../../../test/helpers/actions';
import {
  createAction,
  createActionsWorld,
  expectOneEntry,
  sideEffectSnapshot,
} from '../../../../test/helpers/actions';
import { createFakeClock, createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { captureEvents } from '../../../../test/helpers/people';
import type { TestUser } from '../../../../test/helpers/users';

const t = createTestApp({ clock: createFakeClock(new Date('2026-12-03T10:00:00Z')) });
const { app, prisma, services, eventBus } = t;
const capture = captureEvents(eventBus);
const P = '11111111-1111-4111-8111-111111111111';
const OTHER_P = '22222222-2222-4222-8222-222222222222';

let w: ActionsWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createActionsWorld();
  capture.clear();
});
afterAll(disconnect);

const createdEvents = () => capture.events.filter((e) => e.event === 'action.created');

/** Calls the port inside a real transaction of the runner, like `timeline-postmortem` will. */
const followUp = (actor: TestUser, extra: Record<string, unknown> = {}) =>
  services.transactions.run((tx) =>
    services.actionService.createFollowUp(tx, {
      incidentId: w.resolvedInc.id,
      postmortemId: P,
      title: 'Add alert',
      ownerId: w.resp2.id,
      actorId: actor.id,
      ...extra,
    }),
  );

describe('createFollowUp (T-2.8)', () => {
  it('TC-2.8-01 creates a linked follow-up; the event comes after the caller commits', async () => {
    const view = await followUp(w.resp);
    expect(view).toMatchObject({ type: 'FOLLOW_UP', postmortemId: P, status: 'OPEN', title: 'Add alert' });
    const row = await prisma.actionItem.findUniqueOrThrow({ where: { id: view.id } });
    expect(row).toMatchObject({ type: 'FOLLOW_UP', postmortemId: P, createdById: w.resp.id });
    const details = await expectOneEntry(w.resolvedInc.id, 'ACTION_CREATED', w.resp.id);
    expect(details).toMatchObject({ actionItemId: view.id, type: 'FOLLOW_UP', postmortemId: P });
    expect(createdEvents()).toHaveLength(1);
    expect(createdEvents()[0]!.payload).toMatchObject({
      actionId: view.id,
      type: 'FOLLOW_UP',
      status: 'OPEN',
    });
  });

  it('TC-2.8-02 a caller that throws after the call leaves no row, no entry and no event', async () => {
    const before = await sideEffectSnapshot(capture);
    await expect(
      services.transactions.run(async (tx) => {
        await services.actionService.createFollowUp(tx, {
          incidentId: w.resolvedInc.id,
          postmortemId: P,
          title: 'Add alert',
          ownerId: w.resp2.id,
          actorId: w.resp.id,
        });
        throw new Error('caller fails');
      }),
    ).rejects.toThrow('caller fails');
    expect(await sideEffectSnapshot(capture)).toEqual(before);
  });

  it('TC-2.8-03 an Observer and a non-participant are refused with 403', async () => {
    await expect(followUp(w.obs, { incidentId: w.inc.id })).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    await expect(followUp(w.outsider)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('TC-2.8-04 a Closed incident is 409 INCIDENT_CLOSED', async () => {
    await expect(followUp(w.resp, { incidentId: w.closedInc.id })).rejects.toMatchObject({
      status: 409,
      code: 'INCIDENT_CLOSED',
    });
  });

  it('TC-2.8-05 a deactivated owner is 400 INVALID_OWNER', async () => {
    await expect(followUp(w.resp, { ownerId: w.inactive.id })).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_OWNER',
    });
  });

  it('TC-2.8-06 an input with type is a validation error', async () => {
    await expect(followUp(w.resp, { type: 'MITIGATION' })).rejects.toMatchObject({ name: 'ZodError' });
    expect(await prisma.actionItem.count({ where: { incidentId: w.resolvedInc.id } })).toBe(0);
  });

  it('TC-2.8-07 the follow-up then behaves like any action over REST', async () => {
    const view = await followUp(w.resp);
    const owner = await loginAs(app, w.resp2);
    const status = await owner.post(`${API}/action-items/${view.id}/status`).send({ status: 'IN_PROGRESS' });
    expect(status.status).toBe(200);
    const edit = await owner.patch(`${API}/action-items/${view.id}`).send({ title: 'Add latency alert' });
    expect(edit.status).toBe(200);
    expect(edit.body).toMatchObject({ title: 'Add latency alert', status: 'IN_PROGRESS', postmortemId: P });
  });

  it('refuses a transaction that did not come from the runner', async () => {
    await expect(
      prisma.$transaction((tx) =>
        services.actionService.createFollowUp(tx, {
          incidentId: w.resolvedInc.id,
          postmortemId: P,
          title: 'x',
          ownerId: w.resp.id,
          actorId: w.resp.id,
        }),
      ),
    ).rejects.toThrow('TransactionRunner.run');
  });
});

describe('listByPostmortem (T-2.8)', () => {
  const seed = async () => {
    const a = await createAction({ incident: w.resolvedInc, owner: w.resp2, postmortemId: P, title: 'a' });
    const b = await createAction({
      incident: w.resolvedInc,
      owner: w.resp,
      postmortemId: P,
      title: 'b',
      dueDate: '2026-12-05',
    });
    await createAction({ incident: w.resolvedInc, owner: w.resp, postmortemId: OTHER_P, title: 'other' });
    return { a, b };
  };

  it('TC-2.8-08 returns only that postmortem, in display order, with all permissions false', async () => {
    await seed();
    const items = await services.actionService.listByPostmortem(P);
    expect(items.map((i) => i.title)).toEqual(['b', 'a']);
    for (const item of items) expect(item.permissions).toEqual({ canChangeStatus: false, canEdit: false });
  });

  it('TC-2.8-09 with a viewer the owner row gets permissions', async () => {
    const { a } = await seed();
    const items = await services.actionService.listByPostmortem(P, { viewerId: w.resp2.id });
    const byId = new Map(items.map((i) => [i.id, i]));
    expect(byId.get(a.id)!.permissions).toEqual({ canChangeStatus: true, canEdit: true });
    expect(items.find((i) => i.title === 'b')!.permissions).toEqual({
      canChangeStatus: false,
      canEdit: false,
    });
  });

  it('TC-2.8-10 an unknown postmortem gives an empty list', async () => {
    expect(await services.actionService.listByPostmortem(randomUUID())).toEqual([]);
  });
});

describe('listByIncident (T-2.8)', () => {
  it('TC-2.8-11 gives the same rows as the endpoint with the same filter', async () => {
    await createAction({ incident: w.inc, owner: w.resp, status: 'DONE', title: 'done' });
    const port = await services.actionService.listByIncident(
      w.inc.id,
      { status: ['OPEN'] },
      { viewerId: w.ic.id },
    );
    const http = await (
      await loginAs(app, w.ic)
    ).get(`${API}/incidents/${w.inc.id}/action-items?status=OPEN`);
    expect(port.items.map((i) => i.id)).toEqual(http.body.items.map((i: { id: string }) => i.id));
    expect(port.items.map((i) => i.permissions)).toEqual(
      http.body.items.map((i: { permissions: unknown }) => i.permissions),
    );
    expect(port).toMatchObject({ total: http.body.total, page: 1, pageSize: 20 });
  });

  it('an unknown incident is 404', async () => {
    await expect(services.actionService.listByIncident(randomUUID())).rejects.toMatchObject({ status: 404 });
  });
});
