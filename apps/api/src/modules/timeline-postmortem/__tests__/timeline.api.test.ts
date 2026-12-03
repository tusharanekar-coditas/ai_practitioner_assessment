import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import type { TestAgent } from '../../../../test/helpers/auth';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { declareAs, insertIncident } from '../../../../test/helpers/incidents';
import { createCatalog } from '../../../../test/helpers/services';
import type { TestUser } from '../../../../test/helpers/users';
import { createUser } from '../../../../test/helpers/users';

const t = createTestApp();
const { app, services } = t;

let ic: TestUser;
let icAgent: TestAgent;
let outsiderAgent: TestAgent;

beforeEach(async () => {
  await truncateAll();
  ic = await createUser({ name: 'Ida IC' });
  icAgent = await loginAs(app, ic);
  outsiderAgent = await loginAs(app, await createUser());
  t.clock.set(new Date('2026-12-03T10:00:00.000Z'));
});
afterAll(disconnect);

/** Records one SEVERITY_CHANGED entry `minutes` after the start time (the severity change endpoint ships in T-3.8). */
function recordSeverity(incidentId: string, to: 'SEV1' | 'SEV2' | 'SEV3' | 'SEV4', minutes: number) {
  t.clock.set(new Date(Date.UTC(2026, 11, 3, 10, minutes)));
  return services.transactions.run((tx) =>
    services.timelineService.record(tx, {
      incidentId,
      type: 'SEVERITY_CHANGED',
      actorId: ic.id,
      details: { from: 'SEV3', to },
    }),
  );
}

describe('GET /incidents/:id/timeline (UC-7)', () => {
  it('TC-3.7-01 returns the entries oldest first as TimelineEntryView', async () => {
    const c = await createCatalog();
    const declared = await declareAs(icAgent, { serviceIds: [c.svcA.id] });
    const id = declared.body.id as string;
    await recordSeverity(id, 'SEV1', 5);
    t.clock.set(new Date('2026-12-03T10:10:00.000Z'));
    await services.transactions.run((tx) =>
      services.timelineService.record(tx, {
        incidentId: id,
        type: 'STATUS_CHANGED',
        actorId: ic.id,
        details: { from: 'INVESTIGATING', to: 'IDENTIFIED', isRegression: false },
      }),
    );

    const res = await outsiderAgent.get(`${API}/incidents/${id}/timeline`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((e: { type: string }) => e.type)).toEqual([
      'INCIDENT_DECLARED',
      'SEVERITY_CHANGED',
      'STATUS_CHANGED',
    ]);
    expect(res.body).toMatchObject({ total: 3, page: 1, pageSize: 20 });
    expect(res.body.items[0]).toEqual({
      id: expect.any(String),
      incidentId: id,
      type: 'INCIDENT_DECLARED',
      actor: { id: ic.id, name: 'Ida IC' },
      occurredAt: '2026-12-03T10:00:00.000Z',
      recordedAt: '2026-12-03T10:00:00.000Z',
      isBackfilled: false,
      body: null,
      details: expect.objectContaining({ commander: { id: ic.id, name: 'Ida IC' } }),
      editedAt: null,
      revisionCount: 0,
    });
  });

  it('TC-3.7-02 order=desc reverses', async () => {
    const inc = await insertIncident({ commanderId: ic.id });
    await recordSeverity(inc.id, 'SEV1', 1);
    await recordSeverity(inc.id, 'SEV2', 2);
    const asc = await outsiderAgent.get(`${API}/incidents/${inc.id}/timeline`);
    const desc = await outsiderAgent.get(`${API}/incidents/${inc.id}/timeline?order=desc`);
    expect(asc.body.items.map((e: { details: { to: string } }) => e.details.to)).toEqual(['SEV1', 'SEV2']);
    expect(desc.body.items.map((e: { details: { to: string } }) => e.details.to)).toEqual(['SEV2', 'SEV1']);
  });

  it('TC-3.7-03 paginates: page 2 of size 10 holds entries 11 to 20 of 25', async () => {
    const inc = await insertIncident({ commanderId: ic.id });
    for (let n = 1; n <= 25; n++) await recordSeverity(inc.id, n % 2 === 0 ? 'SEV1' : 'SEV2', n);
    const res = await outsiderAgent.get(`${API}/incidents/${inc.id}/timeline?page=2&pageSize=10`);
    expect(res.body.total).toBe(25);
    expect(res.body.items).toHaveLength(10);
    expect(res.body.items[0].occurredAt).toBe('2026-12-03T10:11:00.000Z');
    expect(res.body.items[9].occurredAt).toBe('2026-12-03T10:20:00.000Z');
  });

  it('TC-3.7-04 an unknown incident is 404; an invalid order or id is 400; no session is 401', async () => {
    const unknown = await outsiderAgent.get(`${API}/incidents/${randomUUID()}/timeline`);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('NOT_FOUND');

    const inc = await insertIncident({ commanderId: ic.id });
    const badOrder = await outsiderAgent.get(`${API}/incidents/${inc.id}/timeline?order=up`);
    expect(badOrder.status).toBe(400);
    const badId = await outsiderAgent.get(`${API}/incidents/abc/timeline`);
    expect(badId.status).toBe(400);

    const anon = await request(app).get(`${API}/incidents/${inc.id}/timeline`);
    expect(anon.status).toBe(401);
  });

  it('TC-3.7-05 an outsider can read the timeline of a CLOSED incident', async () => {
    const inc = await insertIncident({
      commanderId: ic.id,
      status: 'CLOSED',
      resolvedAt: new Date(),
      closedAt: new Date(),
    });
    await recordSeverity(inc.id, 'SEV1', 1);
    const res = await outsiderAgent.get(`${API}/incidents/${inc.id}/timeline`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
  });

  it('shows "System" entries (no actor) as actor null', async () => {
    const inc = await insertIncident({ commanderId: ic.id });
    await services.transactions.run((tx) =>
      services.timelineService.record(tx, {
        incidentId: inc.id,
        type: 'SEVERITY_CHANGED',
        actorId: null,
        details: { from: 'SEV3', to: 'SEV2' },
      }),
    );
    const res = await outsiderAgent.get(`${API}/incidents/${inc.id}/timeline`);
    expect(res.body.items[0].actor).toBeNull();
  });
});
