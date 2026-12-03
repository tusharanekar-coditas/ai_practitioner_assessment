import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { ActionsWorld } from '../../../../test/helpers/actions';
import { createAction, createActionsWorld } from '../../../../test/helpers/actions';
import { createTestApp } from '../../../../test/helpers/app';
import type { TestAgent } from '../../../../test/helpers/auth';
import { API, loginAs } from '../../../../test/helpers/auth';
import { RACE_RUNS, inParallel } from '../../../../test/helpers/concurrency';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { captureEvents } from '../../../../test/helpers/people';

// Race tests need a real Postgres: they depend on the incident row lock (AC-R19, plan A17).

const t = createTestApp();
const { app, prisma, eventBus } = t;
const capture = captureEvents(eventBus);

let w: ActionsWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createActionsWorld();
  capture.clear();
});
afterAll(disconnect);

/** Fresh world per run, so every run starts from the same state. */
async function eachRun(body: () => Promise<void>) {
  for (let run = 0; run < RACE_RUNS; run++) {
    if (run > 0) {
      await truncateAll();
      w = await createActionsWorld();
      capture.clear();
    }
    await body();
  }
}

const statusOf = <T extends { status: number }>(r: PromiseSettledResult<T>): number =>
  r.status === 'fulfilled' ? r.value.status : -1;

const close = (ic: TestAgent, incidentId: string) =>
  ic.post(`${API}/incidents/${incidentId}/status`).send({ status: 'CLOSED' });
const setStatus = (agent: TestAgent, actionId: string, status: string) =>
  agent.post(`${API}/action-items/${actionId}/status`).send({ status });

/** Sequence numbers of the timeline entries of one type on an incident, oldest first. */
const seqs = async (incidentId: string, type: string) =>
  (
    await prisma.timelineEntry.findMany({
      where: { incidentId, type: type as never },
      orderBy: { seq: 'asc' },
    })
  ).map((e) => e.seq);

describe('races between action writes and incident Close (AC-R19)', () => {
  it('TC-2.9-01 Close vs a MITIGATION status change: either order, never a change recorded after Close', async () => {
    await eachRun(async () => {
      const mit = await createAction({ incident: w.resolvedInc, owner: w.resp, type: 'MITIGATION' });
      const [ic, owner] = [await loginAs(app, w.ic), await loginAs(app, w.resp)];
      const [closeRes, statusRes] = await inParallel(
        () => close(ic, w.resolvedInc.id),
        () => setStatus(owner, mit.id, 'DONE'),
      );
      expect(statusOf(closeRes)).toBe(200);
      const row = await prisma.actionItem.findUniqueOrThrow({ where: { id: mit.id } });
      const closeSeq = (await seqs(w.resolvedInc.id, 'STATUS_CHANGED')).at(-1)!;
      const updates = await seqs(w.resolvedInc.id, 'ACTION_UPDATED');
      if (statusOf(statusRes) === 200) {
        expect(row.status).toBe('DONE');
        expect(updates).toHaveLength(1);
        expect(updates[0]! < closeSeq).toBe(true);
      } else {
        expect(statusOf(statusRes)).toBe(409);
        expect(row.status).toBe('OPEN');
        expect(updates).toHaveLength(0);
      }
    });
  });

  it('TC-2.9-02 Close vs a FOLLOW_UP status change: both succeed in either order', async () => {
    await eachRun(async () => {
      const fu = await createAction({ incident: w.resolvedInc, owner: w.resp, type: 'FOLLOW_UP' });
      const [ic, owner] = [await loginAs(app, w.ic), await loginAs(app, w.resp)];
      const [closeRes, statusRes] = await inParallel(
        () => close(ic, w.resolvedInc.id),
        () => setStatus(owner, fu.id, 'DONE'),
      );
      expect(statusOf(closeRes)).toBe(200);
      expect(statusOf(statusRes)).toBe(200);
      expect((await prisma.actionItem.findUniqueOrThrow({ where: { id: fu.id } })).status).toBe('DONE');
      expect(await seqs(w.resolvedInc.id, 'ACTION_UPDATED')).toHaveLength(1);
    });
  });

  it('TC-2.9-03 Close vs create: a create is 201 before Close or 409 after, never a row after Close', async () => {
    await eachRun(async () => {
      const [ic, resp] = [await loginAs(app, w.ic), await loginAs(app, w.resp)];
      const [closeRes, createRes] = await inParallel(
        () => close(ic, w.resolvedInc.id),
        () =>
          resp
            .post(`${API}/incidents/${w.resolvedInc.id}/action-items`)
            .send({ title: 'Racing', type: 'MITIGATION', ownerId: w.resp.id }),
      );
      expect(statusOf(closeRes)).toBe(200);
      const rows = await prisma.actionItem.count({ where: { incidentId: w.resolvedInc.id } });
      const createSeqs = await seqs(w.resolvedInc.id, 'ACTION_CREATED');
      if (statusOf(createRes) === 201) {
        expect(rows).toBe(1);
        expect(createSeqs[0]! < (await seqs(w.resolvedInc.id, 'STATUS_CHANGED')).at(-1)!).toBe(true);
      } else {
        expect(statusOf(createRes)).toBe(409);
        expect(rows).toBe(0);
        expect(createSeqs).toHaveLength(0);
      }
    });
  });
});

describe('races between two writes on one action (AC-R19)', () => {
  it('TC-2.9-04 OPEN to DONE by the owner vs OPEN to CANCELLED by the IC: one wins, the other is INVALID_TRANSITION', async () => {
    await eachRun(async () => {
      const [ic, owner] = [await loginAs(app, w.ic), await loginAs(app, w.resp)];
      const [a, b] = await inParallel(
        () => setStatus(owner, w.mit.id, 'DONE'),
        () => setStatus(ic, w.mit.id, 'CANCELLED'),
      );
      const codes = [statusOf(a), statusOf(b)].sort();
      expect(codes).toEqual([200, 409]);
      const loser = statusOf(a) === 409 ? a : b;
      expect(loser.status === 'fulfilled' && loser.value.body.error.code).toBe('INVALID_TRANSITION');
      expect(await seqs(w.inc.id, 'ACTION_UPDATED')).toHaveLength(1);
      expect(capture.events.filter((e) => e.event === 'action.updated')).toHaveLength(1);
    });
  });

  it('TC-2.9-05 reassign vs an edit by the old owner: serialised; entries match the final row', async () => {
    await eachRun(async () => {
      const [ic, owner] = [await loginAs(app, w.ic), await loginAs(app, w.resp)];
      const [reassign, edit] = await inParallel(
        () => ic.patch(`${API}/action-items/${w.mit.id}`).send({ ownerId: w.resp2.id }),
        () => owner.patch(`${API}/action-items/${w.mit.id}`).send({ title: 'Edited by old owner' }),
      );
      expect(statusOf(reassign)).toBe(200);
      const row = await prisma.actionItem.findUniqueOrThrow({ where: { id: w.mit.id } });
      expect(row.ownerId).toBe(w.resp2.id);
      const updates = await seqs(w.inc.id, 'ACTION_UPDATED');
      if (statusOf(edit) === 200) {
        // The edit ran first, while resp was still the owner.
        expect(row.title).toBe('Edited by old owner');
        expect(updates).toHaveLength(2);
      } else {
        // The reassign ran first, so resp is no longer the owner.
        expect(statusOf(edit)).toBe(403);
        expect(row.title).toBe('Roll back the deploy');
        expect(updates).toHaveLength(1);
      }
    });
  });
});
