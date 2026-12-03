import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { ActionsWorld } from '../../../../test/helpers/actions';
import { createAction, createActionsWorld } from '../../../../test/helpers/actions';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { timelineOf } from '../../../../test/helpers/people';
import type { TestUser } from '../../../../test/helpers/users';

const t = createTestApp();
const { app, prisma } = t;

let w: ActionsWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createActionsWorld();
});
afterAll(disconnect);

const get = async (user: TestUser, path: string) => (await loginAs(app, user)).get(`${API}${path}`);

describe('GET /incidents/:incidentId/action-items (T-2.7)', () => {
  it('TC-2.7-01 any logged-in user, even a non-participant, gets the list', async () => {
    const res = await get(w.outsider, `/incidents/${w.inc.id}/action-items`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].id).toBe(w.mit.id);
  });

  it('TC-2.7-02 filters by status list and type', async () => {
    await createAction({ incident: w.inc, owner: w.resp, status: 'DONE', title: 'done one' });
    await createAction({ incident: w.inc, owner: w.resp, type: 'FOLLOW_UP', title: 'follow one' });
    const open = await get(
      w.ic,
      `/incidents/${w.inc.id}/action-items?status=OPEN,IN_PROGRESS&type=MITIGATION`,
    );
    expect(open.body.items.map((i: { title: string }) => i.title)).toEqual(['Roll back the deploy']);
    const done = await get(w.ic, `/incidents/${w.inc.id}/action-items?status=DONE`);
    expect(done.body.total).toBe(1);
  });

  it('TC-2.7-03 an unknown incident is 404', async () => {
    const res = await get(w.ic, `/incidents/${randomUUID()}/action-items`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('TC-2.7-04 permissions depend on the viewer: owner, IC, other Responder, Admin', async () => {
    const perms = async (user: TestUser) =>
      (await get(user, `/incidents/${w.inc.id}/action-items`)).body.items[0].permissions;
    expect(await perms(w.resp)).toEqual({ canChangeStatus: true, canEdit: true });
    expect(await perms(w.ic)).toEqual({ canChangeStatus: true, canEdit: true });
    expect(await perms(w.resp2)).toEqual({ canChangeStatus: false, canEdit: false });
    expect(await perms(w.admin)).toEqual({ canChangeStatus: false, canEdit: false });
  });

  it('TC-2.7-05 on a Closed incident the IC can change a follow-up status but edit nothing', async () => {
    const res = await get(w.ic, `/incidents/${w.closedInc.id}/action-items`);
    const byId = new Map(res.body.items.map((i: { id: string }) => [i.id, i]));
    expect((byId.get(w.fu.id) as { permissions: unknown }).permissions).toEqual({
      canChangeStatus: true,
      canEdit: false,
    });
    expect((byId.get(w.closedMit.id) as { permissions: unknown }).permissions).toEqual({
      canChangeStatus: false,
      canEdit: false,
    });
  });

  it('a bad status or page size is 400', async () => {
    expect((await get(w.ic, `/incidents/${w.inc.id}/action-items?status=ALL`)).status).toBe(400);
    expect((await get(w.ic, `/incidents/${w.inc.id}/action-items?pageSize=101`)).status).toBe(400);
  });
});

describe('GET /action-items/:id (T-2.7)', () => {
  it('TC-2.7-06 any logged-in user gets one action; an unknown id is 404', async () => {
    const ok = await get(w.outsider, `/action-items/${w.mit.id}`);
    expect(ok.status).toBe(200);
    expect(ok.body.id).toBe(w.mit.id);
    expect(ok.body.permissions).toEqual({ canChangeStatus: false, canEdit: false });
    const missing = await get(w.outsider, `/action-items/${randomUUID()}`);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });

  it('TC-2.7-17 a deactivated owner is shown with isActive false and nothing changes', async () => {
    await prisma.user.update({ where: { id: w.resp.id }, data: { isActive: false } });
    const res = await get(w.ic, `/action-items/${w.mit.id}`);
    expect(res.status).toBe(200);
    expect(res.body.owner).toMatchObject({ id: w.resp.id, isActive: false });
    expect(res.body.status).toBe('OPEN');
  });
});

describe('GET /me/action-items (T-2.7)', () => {
  it('TC-2.7-07 the default shows open statuses across incidents, Closed ones included', async () => {
    await createAction({ incident: w.inc, owner: w.resp, status: 'DONE', title: 'finished' });
    const res = await get(w.resp, '/me/action-items');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    const ids = res.body.items.map((i: { id: string }) => i.id).sort();
    expect(ids).toEqual([w.mit.id, w.fu.id, w.closedMit.id].sort());
  });

  it('TC-2.7-08 status=ALL returns every status', async () => {
    await createAction({ incident: w.inc, owner: w.resp, status: 'DONE', title: 'finished' });
    const res = await get(w.resp, '/me/action-items?status=ALL');
    expect(res.body.total).toBe(4);
  });

  it('TC-2.7-09 type=FOLLOW_UP returns only the follow-up', async () => {
    const res = await get(w.resp, '/me/action-items?type=FOLLOW_UP');
    expect(res.body.items.map((i: { id: string }) => i.id)).toEqual([w.fu.id]);
  });

  it('TC-2.7-10 dueBefore returns only actions due strictly before it', async () => {
    await createAction({ incident: w.inc, owner: w.outsider, title: 'a', dueDate: '2026-12-09' });
    await createAction({ incident: w.inc, owner: w.outsider, title: 'b', dueDate: '2026-12-10' });
    await createAction({ incident: w.inc, owner: w.outsider, title: 'c', dueDate: null });
    const res = await get(w.outsider, '/me/action-items?dueBefore=2026-12-10');
    expect(res.body.items.map((i: { title: string }) => i.title)).toEqual(['a']);
  });

  it('TC-2.7-11 TC-2.7-12 sorts by due date with no due date last, in both directions', async () => {
    await createAction({ incident: w.inc, owner: w.outsider, title: 'late', dueDate: '2026-12-12' });
    await createAction({ incident: w.inc, owner: w.outsider, title: 'none', dueDate: null });
    await createAction({ incident: w.inc, owner: w.outsider, title: 'early', dueDate: '2026-12-05' });
    const titles = async (q: string) =>
      (await get(w.outsider, `/me/action-items${q}`)).body.items.map((i: { title: string }) => i.title);
    expect(await titles('')).toEqual(['early', 'late', 'none']);
    expect(await titles('?sort=dueDate&order=desc')).toEqual(['late', 'early', 'none']);
  });

  it('TC-2.7-13 sorts by createdAt and updatedAt', async () => {
    await createAction({
      incident: w.inc,
      owner: w.outsider,
      title: 'first',
      createdAt: new Date('2026-12-01T10:00:00Z'),
    });
    await createAction({
      incident: w.inc,
      owner: w.outsider,
      title: 'second',
      createdAt: new Date('2026-12-02T10:00:00Z'),
    });
    const titles = async (q: string) =>
      (await get(w.outsider, `/me/action-items${q}`)).body.items.map((i: { title: string }) => i.title);
    expect(await titles('?sort=createdAt&order=desc')).toEqual(['second', 'first']);
    expect((await get(w.outsider, '/me/action-items?sort=updatedAt')).status).toBe(200);
  });

  it('TC-2.7-14 a bad sort, status or dueBefore is 400', async () => {
    for (const q of ['?sort=title', '?status=FOO', '?dueBefore=tomorrow']) {
      const res = await get(w.resp, `/me/action-items${q}`);
      expect(res.status, q).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('TC-2.7-15 a user who owns nothing gets an empty page', async () => {
    const res = await get(w.outsider, '/me/action-items');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
  });

  it('TC-2.7-16 permissions of the owner: mitigation, Closed follow-up, Closed mitigation', async () => {
    const res = await get(w.resp, '/me/action-items');
    const perm = (id: string) => res.body.items.find((i: { id: string }) => i.id === id).permissions;
    expect(perm(w.mit.id)).toEqual({ canChangeStatus: true, canEdit: true });
    expect(perm(w.fu.id)).toEqual({ canChangeStatus: true, canEdit: false });
    expect(perm(w.closedMit.id)).toEqual({ canChangeStatus: false, canEdit: false });
  });
});

describe('closing an incident with open actions (AC-R17, OQ-8)', () => {
  it('TC-2.7-18 Close succeeds, the mitigation stays OPEN and no action entry is written', async () => {
    const open = await createAction({ incident: w.resolvedInc, owner: w.resp, type: 'MITIGATION' });
    const ic = await loginAs(app, w.ic);
    const res = await ic.post(`${API}/incidents/${w.resolvedInc.id}/status`).send({ status: 'CLOSED' });
    expect(res.status).toBe(200);
    const row = await prisma.actionItem.findUniqueOrThrow({ where: { id: open.id } });
    expect(row.status).toBe('OPEN');
    expect(await timelineOf(w.resolvedInc.id, ['ACTION_CREATED', 'ACTION_UPDATED'])).toEqual([]);
  });
});
