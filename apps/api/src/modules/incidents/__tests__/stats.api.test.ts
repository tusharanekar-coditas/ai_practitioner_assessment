import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import type { TestAgent } from '../../../../test/helpers/auth';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { insertIncident } from '../../../../test/helpers/incidents';
import { createUser } from '../../../../test/helpers/users';
import type { TestUser } from '../../../../test/helpers/users';

const { app } = createTestApp();

let ic: TestUser;
let agent: TestAgent;

beforeEach(async () => {
  await truncateAll();
  ic = await createUser();
  agent = await loginAs(app, await createUser());
});
afterAll(disconnect);

describe('GET /incidents/stats (UC-8)', () => {
  it('TC-3.6-01 counts active incidents by severity and the resolved ones awaiting close', async () => {
    await insertIncident({ commanderId: ic.id, severity: 'SEV1', status: 'INVESTIGATING' });
    await insertIncident({ commanderId: ic.id, severity: 'SEV1', status: 'IDENTIFIED' });
    await insertIncident({ commanderId: ic.id, severity: 'SEV3', status: 'MONITORING' });
    await insertIncident({
      commanderId: ic.id,
      severity: 'SEV2',
      status: 'RESOLVED',
      resolvedAt: new Date(),
    });
    await insertIncident({
      commanderId: ic.id,
      severity: 'SEV1',
      status: 'CLOSED',
      resolvedAt: new Date(),
      closedAt: new Date(),
    });
    const res = await agent.get(`${API}/incidents/stats`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      active: { SEV1: 2, SEV2: 0, SEV3: 1, SEV4: 0, total: 3 },
      resolvedAwaitingClose: 1,
    });
  });

  it('TC-3.6-02 an empty database gives all zeros', async () => {
    const res = await agent.get(`${API}/incidents/stats`);
    expect(res.body).toEqual({
      active: { SEV1: 0, SEV2: 0, SEV3: 0, SEV4: 0, total: 0 },
      resolvedAwaitingClose: 0,
    });
  });

  it('TC-3.6-03 "stats" is not read as an incident ref (route order)', async () => {
    const res = await agent.get(`${API}/incidents/stats`);
    expect(res.status).toBe(200);
    expect(res.body.error).toBeUndefined();
  });

  it('TC-3.6-04 no session is 401', async () => {
    const res = await request(app).get(`${API}/incidents/stats`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});
