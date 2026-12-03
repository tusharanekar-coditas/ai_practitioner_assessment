import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionsWorld } from '../../../../test/helpers/actions';
import { createActionsWorld } from '../../../../test/helpers/actions';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { captureEvents, timelineOf } from '../../../../test/helpers/people';
import { queueActionEvent } from '../actions.events';
import type { ActionWriteContext } from '../actions.service';
import { actionsRepository as repo } from '../actions.repository';

const t = createTestApp();
const { app, prisma, services, eventBus } = t;
const capture = captureEvents(eventBus);

let w: ActionsWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createActionsWorld();
  capture.clear();
  t.logs.lines.length = 0;
  vi.restoreAllMocks();
});
afterAll(disconnect);

const SECRET_TITLE = 'Very secret title';

/** A flow body that creates an action, writes its entry and queues the event, like a real create. */
const createBody = (w2: ActionsWorld) => async (ctx: ActionWriteContext) => {
  const actionId = await repo.insert(ctx.tx, {
    incidentId: ctx.incident.id,
    postmortemId: null,
    type: 'MITIGATION',
    title: SECRET_TITLE,
    description: 'secret description',
    ownerId: w2.resp2.id,
    createdById: ctx.actor.id,
    dueDate: null,
  });
  await services.timelineService.record(ctx.tx, {
    incidentId: ctx.incident.id,
    type: 'ACTION_CREATED',
    actorId: ctx.actor.id,
    occurredAt: ctx.now,
    details: {
      actionItemId: actionId,
      title: SECRET_TITLE,
      type: 'MITIGATION',
      owner: { id: w2.resp2.id, name: w2.resp2.name },
      dueDate: null,
      postmortemId: null,
    },
  });
  queueActionEvent(
    { events: ctx.events, incidentId: ctx.incident.id, actorId: ctx.actor.id, occurredAt: ctx.now },
    'action.created',
    { actionId, ownerId: w2.resp2.id, type: 'MITIGATION', status: 'OPEN' },
  );
  return { actionId, event: { name: 'action.created' as const } };
};

describe('routes (T-2.3)', () => {
  it('TC-2.3-01 every route answers 401 UNAUTHENTICATED without a session', async () => {
    const id = randomUUID();
    const calls = [
      request(app).get(`${API}/incidents/${id}/action-items`),
      request(app).post(`${API}/incidents/${id}/action-items`).send({}),
      request(app).get(`${API}/action-items/${id}`),
      request(app).patch(`${API}/action-items/${id}`).send({}),
      request(app).post(`${API}/action-items/${id}/status`).send({ status: 'DONE' }),
      request(app).get(`${API}/me/action-items`),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('TC-2.3-02 a malformed id or body is a 400 before any database call', async () => {
    const agent = await loginAs(app, w.resp);
    const spies = [
      vi.spyOn(prisma, '$transaction'),
      vi.spyOn(prisma.actionItem, 'findUnique'),
      vi.spyOn(prisma.actionItem, 'findMany'),
      vi.spyOn(prisma.incident, 'findUnique'),
    ];
    const calls = [
      agent
        .post(`${API}/incidents/not-a-uuid/action-items`)
        .send({ title: 'x', type: 'MITIGATION', ownerId: w.resp.id }),
      agent.get(`${API}/action-items/123`),
      agent.get(`${API}/incidents/not-a-uuid/action-items`),
      agent.patch(`${API}/action-items/123`).send({}),
      agent.post(`${API}/action-items/${w.mit.id}/status`).send({ status: 'nope' }),
      agent.get(`${API}/me/action-items?sort=title`),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe('write skeleton (T-2.3)', () => {
  it('a body that succeeds commits the row, one entry and one event, in that order of visibility', async () => {
    const result = await services.actionService.write.run(w.resp, { incidentId: w.inc.id }, async (ctx) => {
      expect(capture.events.filter((e) => e.event === 'action.created')).toEqual([]);
      return createBody(w)(ctx);
    });
    expect(result.incidentId).toBe(w.inc.id);
    expect(await prisma.actionItem.count({ where: { incidentId: w.inc.id } })).toBe(2);
    expect(await timelineOf(w.inc.id, ['ACTION_CREATED'])).toHaveLength(1);
  });

  it('gives the body the incident, a fresh action and the actor role for an action target', async () => {
    let seen: Partial<ActionWriteContext> = {};
    await services.actionService.write.run(w.ic, { actionId: w.mit.id }, async (ctx) => {
      seen = { incident: ctx.incident, action: ctx.action, role: ctx.role };
      return { actionId: ctx.action!.id };
    });
    expect(seen.incident?.id).toBe(w.inc.id);
    expect(seen.action).toMatchObject({
      id: w.mit.id,
      ownerId: w.resp.id,
      type: 'MITIGATION',
      status: 'OPEN',
    });
    expect(seen.role).toBe('COMMANDER');
  });

  it('an unknown action is 404 and an unknown incident is 404', async () => {
    const body = async () => ({ actionId: 'x' });
    await expect(
      services.actionService.write.run(w.ic, { actionId: randomUUID() }, body),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(
      services.actionService.write.run(w.ic, { incidentId: randomUUID() }, body),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('TC-2.3-03 a flow that throws after the timeline entry leaves no row, no entry and no event', async () => {
    const before = await timelineOf(w.inc.id);
    await expect(
      services.actionService.write.run(w.resp, { incidentId: w.inc.id }, async (ctx) => {
        await createBody(w)(ctx);
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    expect(await prisma.actionItem.count({ where: { incidentId: w.inc.id } })).toBe(1);
    expect(await timelineOf(w.inc.id)).toEqual(before);
    expect(capture.events).toEqual([]);
  });

  it('TC-2.3-03 a timeline record that throws rolls the action back too', async () => {
    vi.spyOn(services.timelineService, 'record').mockRejectedValueOnce(new Error('timeline down'));
    await expect(
      services.actionService.write.run(w.resp, { incidentId: w.inc.id }, createBody(w)),
    ).rejects.toThrow('timeline down');
    expect(await prisma.actionItem.count({ where: { incidentId: w.inc.id } })).toBe(1);
    expect(capture.events).toEqual([]);
  });

  it('TC-2.3-04 nothing queued reaches the bus when the transaction rolls back', async () => {
    await expect(
      services.actionService.write.run(w.resp, { incidentId: w.inc.id }, async (ctx) => {
        await createBody(w)(ctx);
        throw new Error('roll back after record');
      }),
    ).rejects.toThrow();
    expect(capture.events.filter((e) => e.event === 'action.created')).toEqual([]);
    expect(capture.events.filter((e) => e.event === 'timeline.entry-created')).toEqual([]);
  });

  it('TC-2.3-05 the event is emitted once, only after commit', async () => {
    const emittedDuringBody: number[] = [];
    await services.actionService.write.run(w.resp, { incidentId: w.inc.id }, async (ctx) => {
      const result = await createBody(w)(ctx);
      emittedDuringBody.push(capture.events.length);
      return result;
    });
    expect(emittedDuringBody).toEqual([0]);
    expect(capture.events.filter((e) => e.event === 'action.created')).toHaveLength(1);
    expect(capture.events.filter((e) => e.event === 'timeline.entry-created')).toHaveLength(1);
  });

  it('TC-2.3-06 one info log with the ids and no title or description', async () => {
    const result = await services.actionService.write.run(w.resp, { incidentId: w.inc.id }, createBody(w));
    const logs = t.logs.records().filter((r) => r.event === 'action.created');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      level: 30,
      event: 'action.created',
      actorId: w.resp.id,
      incidentId: w.inc.id,
      actionId: result.actionId,
    });
    expect(t.logs.text()).not.toContain(SECRET_TITLE);
    expect(t.logs.text()).not.toContain('secret description');
  });

  it('a no-op outcome logs nothing', async () => {
    await services.actionService.write.run(w.ic, { actionId: w.mit.id }, async (ctx) => ({
      actionId: ctx.action!.id,
    }));
    expect(
      t.logs.records().filter((r) => r.event === 'action.updated' || r.event === 'action.created'),
    ).toEqual([]);
  });

  it('inTransaction runs inside a transaction the caller owns and queues on its queue', async () => {
    await services.transactions.run(async (tx, events) => {
      await services.actionService.write.inTransaction(
        tx,
        events,
        w.resp,
        { incidentId: w.inc.id },
        createBody(w),
      );
    });
    expect(capture.events.filter((e) => e.event === 'action.created')).toHaveLength(1);
    // and rolls back with the caller
    capture.clear();
    await expect(
      services.transactions.run(async (tx, events) => {
        await services.actionService.write.inTransaction(
          tx,
          events,
          w.resp,
          { incidentId: w.inc.id },
          createBody(w),
        );
        throw new Error('caller fails');
      }),
    ).rejects.toThrow('caller fails');
    expect(await prisma.actionItem.count({ where: { incidentId: w.inc.id } })).toBe(2);
    expect(capture.events).toEqual([]);
  });
});
