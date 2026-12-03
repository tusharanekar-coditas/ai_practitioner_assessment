import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { insertIncident } from '../../../../test/helpers/incidents';
import { createUser } from '../../../../test/helpers/users';
import { createTimelineService } from '../index';

const t = createTestApp();
const { prisma, services, clock, eventBus } = t;
const timeline = createTimelineService({ prisma, clock, userService: services.userService });
const tx = services.transactions;

const events: unknown[] = [];
eventBus.on('timeline.entry-created', (p) => {
  events.push(p);
});

beforeEach(async () => {
  await truncateAll();
  events.length = 0;
  clock.set(new Date('2026-12-03T10:00:00.000Z'));
});
afterAll(disconnect);

const SEVERITY_CHANGE = { from: 'SEV2', to: 'SEV1' } as const;

describe('timelineService.record (UC-1, TL-1)', () => {
  it('TC-2.3-01 inserts a row, returns the view with the actor name, and emits once after commit', async () => {
    const actor = await createUser({ name: 'Ida IC' });
    const inc = await insertIncident({ commanderId: actor.id });

    let seenBeforeCommit = -1;
    const view = await tx.run(async (txc) => {
      const v = await timeline.record(txc, {
        incidentId: inc.id,
        type: 'SEVERITY_CHANGED',
        actorId: actor.id,
        details: SEVERITY_CHANGE,
      });
      seenBeforeCommit = events.length;
      return v;
    });

    expect(seenBeforeCommit).toBe(0);
    expect(view).toMatchObject({
      incidentId: inc.id,
      type: 'SEVERITY_CHANGED',
      actor: { id: actor.id, name: 'Ida IC' },
      isBackfilled: false,
      body: null,
      details: SEVERITY_CHANGE,
      editedAt: null,
      revisionCount: 0,
    });
    expect(await prisma.timelineEntry.count()).toBe(1);
    expect(events).toEqual([
      {
        incidentId: inc.id,
        actorId: actor.id,
        occurredAt: '2026-12-03T10:00:00.000Z',
        entryId: view.id,
        type: 'SEVERITY_CHANGED',
      },
    ]);
  });

  it('TC-2.3-02 a rolled-back transaction leaves no row and no event', async () => {
    const actor = await createUser();
    const inc = await insertIncident({ commanderId: actor.id });
    await expect(
      tx.run(async (txc) => {
        await timeline.record(txc, {
          incidentId: inc.id,
          type: 'SEVERITY_CHANGED',
          actorId: actor.id,
          details: SEVERITY_CHANGE,
        });
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    expect(await prisma.timelineEntry.count()).toBe(0);
    expect(events).toHaveLength(0);
  });

  it('TC-2.3-03 details that do not match the type are refused and nothing is inserted', async () => {
    const actor = await createUser();
    const inc = await insertIncident({ commanderId: actor.id });
    await expect(
      tx.run((txc) =>
        timeline.record(txc, {
          incidentId: inc.id,
          type: 'STATUS_CHANGED',
          actorId: actor.id,
          // Missing isRegression, and cast to get past the compiler on purpose.
          details: { from: 'IDENTIFIED', to: 'MONITORING' } as never,
        }),
      ),
    ).rejects.toThrow();
    expect(await prisma.timelineEntry.count()).toBe(0);
    expect(events).toHaveLength(0);
  });

  it('TC-2.3-04 NOTE is refused', async () => {
    const actor = await createUser();
    const inc = await insertIncident({ commanderId: actor.id });
    await expect(
      tx.run((txc) =>
        timeline.record(txc, { incidentId: inc.id, type: 'NOTE', actorId: actor.id, details: {} } as never),
      ),
    ).rejects.toThrow('NOTE');
    expect(await prisma.timelineEntry.count()).toBe(0);
  });

  it('refuses a transaction that was not started by the runner (no after-commit queue)', async () => {
    const actor = await createUser();
    const inc = await insertIncident({ commanderId: actor.id });
    await expect(
      prisma.$transaction((raw) =>
        timeline.record(raw, {
          incidentId: inc.id,
          type: 'SEVERITY_CHANGED',
          actorId: actor.id,
          details: SEVERITY_CHANGE,
        }),
      ),
    ).rejects.toThrow('TransactionRunner');
  });

  it('TC-2.3-05 occurredAt defaults to the clock; an explicit one is kept; recordedAt is always the clock', async () => {
    const actor = await createUser();
    const inc = await insertIncident({ commanderId: actor.id });
    const earlier = new Date('2026-12-03T09:00:00.000Z');
    const [a, b] = await tx.run(async (txc) => [
      await timeline.record(txc, {
        incidentId: inc.id,
        type: 'SEVERITY_CHANGED',
        actorId: actor.id,
        details: SEVERITY_CHANGE,
      }),
      await timeline.record(txc, {
        incidentId: inc.id,
        type: 'SEVERITY_CHANGED',
        actorId: actor.id,
        details: SEVERITY_CHANGE,
        occurredAt: earlier,
      }),
    ]);
    expect(a!.occurredAt).toBe('2026-12-03T10:00:00.000Z');
    expect(b!.occurredAt).toBe('2026-12-03T09:00:00.000Z');
    expect(a!.recordedAt).toBe('2026-12-03T10:00:00.000Z');
    expect(b!.recordedAt).toBe('2026-12-03T10:00:00.000Z');
  });

  it('TC-2.3-07 a null actor gives actor null', async () => {
    const owner = await createUser();
    const inc = await insertIncident({ commanderId: owner.id });
    const view = await tx.run((txc) =>
      timeline.record(txc, {
        incidentId: inc.id,
        type: 'SEVERITY_CHANGED',
        actorId: null,
        details: SEVERITY_CHANGE,
      }),
    );
    expect(view.actor).toBeNull();
  });
});

describe('timelineService.list (TP-R9)', () => {
  it('TC-2.3-06 entries with equal timestamps are ordered by seq; desc reverses', async () => {
    const actor = await createUser();
    const inc = await insertIncident({ commanderId: actor.id });
    await tx.run(async (txc) => {
      for (const to of ['SEV1', 'SEV3', 'SEV4'] as const) {
        await timeline.record(txc, {
          incidentId: inc.id,
          type: 'SEVERITY_CHANGED',
          actorId: actor.id,
          details: { from: 'SEV2', to },
        });
      }
    });
    const tos = async (order: 'asc' | 'desc') =>
      (await timeline.list(inc.id, { order, page: 1, pageSize: 20 })).items.map((e) => e.details.to);
    expect(await tos('asc')).toEqual(['SEV1', 'SEV3', 'SEV4']);
    expect(await tos('desc')).toEqual(['SEV4', 'SEV3', 'SEV1']);
  });

  it('orders by occurredAt first, then paginates with a total', async () => {
    const actor = await createUser();
    const inc = await insertIncident({ commanderId: actor.id });
    await tx.run(async (txc) => {
      // Recorded second but happened first.
      await timeline.record(txc, {
        incidentId: inc.id,
        type: 'SEVERITY_CHANGED',
        actorId: actor.id,
        details: { from: 'SEV2', to: 'SEV1' },
      });
      await timeline.record(txc, {
        incidentId: inc.id,
        type: 'SEVERITY_CHANGED',
        actorId: actor.id,
        details: { from: 'SEV2', to: 'SEV3' },
        occurredAt: new Date('2026-12-03T08:00:00.000Z'),
      });
    });
    const page1 = await timeline.list(inc.id, { order: 'asc', page: 1, pageSize: 1 });
    expect(page1.total).toBe(2);
    expect(page1.items.map((e) => e.details.to)).toEqual(['SEV3']);
    const page2 = await timeline.list(inc.id, { order: 'asc', page: 2, pageSize: 1 });
    expect(page2.items.map((e) => e.details.to)).toEqual(['SEV1']);
  });

  it('batches the actor lookup: one user query for the whole page', async () => {
    const a = await createUser();
    const b = await createUser();
    const inc = await insertIncident({ commanderId: a.id });
    await tx.run(async (txc) => {
      for (const actorId of [a.id, b.id, a.id]) {
        await timeline.record(txc, {
          incidentId: inc.id,
          type: 'SEVERITY_CHANGED',
          actorId,
          details: SEVERITY_CHANGE,
        });
      }
    });
    const spy = vi.spyOn(prisma.user, 'findMany');
    const page = await timeline.list(inc.id, { order: 'asc', page: 1, pageSize: 20 });
    expect(page.items.map((e) => e.actor?.id)).toEqual([a.id, b.id, a.id]);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
