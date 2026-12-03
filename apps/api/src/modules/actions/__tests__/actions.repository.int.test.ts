import { PrismaClient } from '@prisma/client';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createAction, createActionsWorld } from '../../../../test/helpers/actions';
import { disconnect, testPrisma, truncateAll } from '../../../../test/helpers/db';
import { testDatabaseUrl } from '../../../../test/helpers/env';
import { toActionItemView } from '../actions.mapper';
import { actionsRepository as repo } from '../actions.repository';

const prisma = testPrisma();
const ALL_PERMISSIONS = { canChangeStatus: false, canEdit: false };

beforeEach(truncateAll);
afterAll(disconnect);

describe('actions repository and mapper', () => {
  it('TC-2.2-01 getView returns the owner, creator and incident refs', async () => {
    const w = await createActionsWorld();
    const row = await repo.getView(prisma, w.mit.id);
    expect(row).not.toBeNull();
    const view = toActionItemView(row!, ALL_PERMISSIONS);
    expect(view.owner).toEqual({ id: w.resp.id, name: w.resp.name, isActive: true });
    expect(view.createdBy).toEqual({ id: w.ic.id, name: w.ic.name });
    expect(view.incident).toEqual({
      id: w.inc.id,
      number: w.inc.number,
      title: w.inc.title,
      status: 'INVESTIGATING',
    });
    expect(view.incident.number).toMatch(/^INC-\d{4}$/);
    expect(view.dueDate).toBeNull();
    expect(view.permissions).toEqual(ALL_PERMISSIONS);
  });

  it('TC-2.2-02 a due date is a plain YYYY-MM-DD string', async () => {
    const w = await createActionsWorld();
    const view = toActionItemView((await repo.getView(prisma, w.fu.id))!, ALL_PERMISSIONS);
    expect(view.dueDate).toBe('2026-12-10');
  });

  it('getView is null for an unknown id', async () => {
    expect(await repo.getView(prisma, '00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it('TC-2.2-03 a page of 20 out of 30 takes at most two queries and none per row', async () => {
    const w = await createActionsWorld();
    for (let i = 0; i < 30; i++)
      await createAction({ incident: w.resolvedInc, owner: w.resp2, title: `Action ${i}` });
    const queries: string[] = [];
    const counting = new PrismaClient({
      datasources: { db: { url: testDatabaseUrl() } },
      log: [{ emit: 'event', level: 'query' }],
    });
    counting.$on('query', (e) => queries.push(e.query));
    try {
      const { rows, total } = await repo.listByIncident(
        counting,
        w.resolvedInc.id,
        {},
        { page: 1, pageSize: 20 },
      );
      expect(rows).toHaveLength(20);
      expect(total).toBe(30);
      const selects = queries.filter((q) => /^\s*SELECT/i.test(q));
      expect(selects.length).toBeLessThanOrEqual(2);
    } finally {
      await counting.$disconnect();
    }
  });

  it('TC-2.2-04 lists in display order: status, due date (none last), then creation', async () => {
    const w = await createActionsWorld();
    const mk = (
      title: string,
      status: 'OPEN' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED',
      dueDate: string | null,
      at: string,
    ) =>
      createAction({
        incident: w.resolvedInc,
        owner: w.resp2,
        title,
        status,
        dueDate,
        createdAt: new Date(at),
      });
    await mk('done 12-01', 'DONE', '2026-12-01', '2026-12-01T10:00:00Z');
    await mk('open none', 'OPEN', null, '2026-12-01T10:01:00Z');
    await mk('open 12-05', 'OPEN', '2026-12-05', '2026-12-01T10:02:00Z');
    await mk('cancelled', 'CANCELLED', null, '2026-12-01T10:03:00Z');
    await mk('progress 12-04', 'IN_PROGRESS', '2026-12-04', '2026-12-01T10:04:00Z');
    await mk('open 12-05 later', 'OPEN', '2026-12-05', '2026-12-01T10:05:00Z');
    const { rows } = await repo.listByIncident(prisma, w.resolvedInc.id, {}, { page: 1, pageSize: 20 });
    expect(rows.map((r) => r.title)).toEqual([
      'open 12-05',
      'open 12-05 later',
      'open none',
      'progress 12-04',
      'done 12-01',
      'cancelled',
    ]);
  });

  it('TC-2.2-05 listByOwner returns only the owner rows, across incidents', async () => {
    const w = await createActionsWorld();
    await createAction({ incident: w.inc, owner: w.resp2, title: 'not resp' });
    const { rows, total } = await repo.listByOwner(
      prisma,
      w.resp.id,
      { status: 'ALL', sort: 'dueDate', order: 'asc' },
      { page: 1, pageSize: 20 },
    );
    expect(total).toBe(3);
    expect(new Set(rows.map((r) => r.owner.id))).toEqual(new Set([w.resp.id]));
    expect(new Set(rows.map((r) => r.incident.id))).toEqual(new Set([w.inc.id, w.closedInc.id]));
  });

  it('listByOwner filters by status, type and dueBefore, and orders without due date last in both directions', async () => {
    const w = await createActionsWorld();
    const mk = (title: string, dueDate: string | null, at: string) =>
      createAction({ incident: w.resolvedInc, owner: w.outsider, title, dueDate, createdAt: new Date(at) });
    await mk('a 12-12', '2026-12-12', '2026-12-01T10:00:00Z');
    await mk('b none', null, '2026-12-01T10:01:00Z');
    await mk('c 12-05', '2026-12-05', '2026-12-01T10:02:00Z');
    const page = { page: 1, pageSize: 20 };
    const run = (f: Partial<Parameters<typeof repo.listByOwner>[2]>) =>
      repo.listByOwner(prisma, w.outsider.id, { status: 'ALL', sort: 'dueDate', order: 'asc', ...f }, page);
    expect((await run({})).rows.map((r) => r.title)).toEqual(['c 12-05', 'a 12-12', 'b none']);
    expect((await run({ order: 'desc' })).rows.map((r) => r.title)).toEqual(['a 12-12', 'c 12-05', 'b none']);
    expect((await run({ dueBefore: '2026-12-12' })).rows.map((r) => r.title)).toEqual(['c 12-05']);
    expect((await run({ sort: 'createdAt', order: 'desc' })).rows.map((r) => r.title)).toEqual([
      'c 12-05',
      'b none',
      'a 12-12',
    ]);
    expect((await run({ status: ['DONE'] })).total).toBe(0);
    expect((await run({ type: 'FOLLOW_UP' })).total).toBe(0);
  });

  it('listByPostmortem returns only the follow-ups of that postmortem', async () => {
    const w = await createActionsWorld();
    const p1 = '11111111-1111-4111-8111-111111111111';
    const p2 = '22222222-2222-4222-8222-222222222222';
    await createAction({ incident: w.resolvedInc, owner: w.resp, postmortemId: p1, title: 'one' });
    await createAction({ incident: w.resolvedInc, owner: w.resp, postmortemId: p1, title: 'two' });
    await createAction({ incident: w.resolvedInc, owner: w.resp, postmortemId: p2, title: 'other' });
    const rows = await repo.listByPostmortem(prisma, p1);
    expect(rows.map((r) => r.title).sort()).toEqual(['one', 'two']);
    expect(await repo.listByPostmortem(prisma, '33333333-3333-4333-8333-333333333333')).toEqual([]);
  });
});
