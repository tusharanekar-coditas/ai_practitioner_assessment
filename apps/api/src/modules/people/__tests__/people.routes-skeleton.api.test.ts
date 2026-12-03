import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import type { PeopleWorld } from '../../../../test/helpers/people';
import { createPeopleWorld } from '../../../../test/helpers/people';

const { app } = createTestApp();

let w: PeopleWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createPeopleWorld();
});
afterAll(disconnect);

interface UnbuiltRoute {
  name: string;
  method: 'post' | 'patch' | 'delete';
  path: (w: PeopleWorld) => string;
  body?: object;
}

// Each entry is removed in the task that builds its route (T-1.6 to T-1.9). When all are built the list is empty.
const UNBUILT: UnbuiltRoute[] = [
  {
    name: 'join',
    method: 'post',
    path: (x) => `/incidents/${x.inc.id}/participants/me`,
    body: { role: 'RESPONDER' },
  },
  { name: 'leave', method: 'delete', path: (x) => `/incidents/${x.inc.id}/participants/me` },
  {
    name: 'add',
    method: 'post',
    path: (x) => `/incidents/${x.inc.id}/participants`,
    body: { userId: '9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f', role: 'RESPONDER' },
  },
  {
    name: 'change role',
    method: 'patch',
    path: (x) => `/incidents/${x.inc.id}/participants/${x.resp.id}`,
    body: { role: 'OBSERVER' },
  },
  { name: 'remove', method: 'delete', path: (x) => `/incidents/${x.inc.id}/participants/${x.resp.id}` },
  {
    name: 'hand off',
    method: 'post',
    path: (x) => `/incidents/${x.inc.id}/commander`,
    body: { userId: '9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f' },
  },
];

describe('unbuilt write routes (TC-1.5-08)', () => {
  it('answer 501 after authentication and validation until their task lands', async () => {
    const agent = await loginAs(app, w.ic);
    for (const route of UNBUILT) {
      const res = await agent[route.method](`${API}${route.path(w)}`).send(route.body);
      expect(res.status, route.name).toBe(501);
    }
  });

  it('an unknown people route is still the JSON 404', async () => {
    const agent = await loginAs(app, w.ic);
    const res = await agent.get(`${API}/incidents/${w.inc.id}/participants/me/extra`);
    expect(res.status).toBe(404);
  });
});
