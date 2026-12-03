import type { IncidentStatus, Severity } from '@im/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostmortemGate } from '../../timeline-postmortem';
import { createTestApp } from '../../../../test/helpers/app';
import type { TestAgent } from '../../../../test/helpers/auth';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import type { InsertedIncident } from '../../../../test/helpers/incidents';
import { addParticipant, insertIncident } from '../../../../test/helpers/incidents';
import type { TestUser } from '../../../../test/helpers/users';
import { createUser } from '../../../../test/helpers/users';

const t = createTestApp();
const { app, prisma } = t;

let ic: TestUser;
let icAgent: TestAgent;
let responderAgent: TestAgent;
let adminAgent: TestAgent;
let responder: TestUser;

const events: { name: string; payload: Record<string, unknown> }[] = [];
for (const name of ['incident.status-changed', 'timeline.entry-created'] as const) {
  t.eventBus.on(name, (payload) => {
    events.push({ name, payload: payload as unknown as Record<string, unknown> });
  });
}

const START = new Date('2026-12-03T10:00:00.000Z');
const minutes = (n: number) => new Date(START.getTime() + n * 60_000);

beforeEach(async () => {
  await truncateAll();
  ic = await createUser({ name: 'Ida IC' });
  responder = await createUser();
  icAgent = await loginAs(app, ic);
  responderAgent = await loginAs(app, responder);
  adminAgent = await loginAs(app, await createUser({ role: 'ADMIN' }));
  events.length = 0;
  t.logs.lines.length = 0;
  t.clock.set(START);
});
afterAll(disconnect);

async function make(status: IncidentStatus, severity: Severity = 'SEV3'): Promise<InsertedIncident> {
  const inc = await insertIncident({
    commanderId: ic.id,
    severity,
    status,
    resolvedAt: status === 'RESOLVED' ? START : null,
  });
  await addParticipant(inc.id, responder.id, 'RESPONDER');
  return inc;
}

const post = (agent: TestAgent, id: string, body: unknown) =>
  agent.post(`${API}/incidents/${id}/status`).send(body as object);
const entriesOf = (id: string) => prisma.timelineEntry.findMany({ where: { incidentId: id } });
const rowOf = (id: string) => prisma.incident.findUniqueOrThrow({ where: { id } });

describe('POST /incidents/:id/status (UC-3)', () => {
  it('TC-3.9-01 the IC walks a SEV3 incident through the whole lifecycle', async () => {
    const inc = await make('INVESTIGATING');
    const steps: IncidentStatus[] = ['IDENTIFIED', 'MONITORING', 'RESOLVED', 'CLOSED'];
    for (const [i, status] of steps.entries()) {
      t.clock.set(minutes(i + 1));
      const res = await post(icAgent, inc.id, { status });
      expect(res.status, status).toBe(200);
      expect(res.body.status).toBe(status);
      if (status === 'RESOLVED') expect(res.body.resolvedAt).toBe(minutes(i + 1).toISOString());
      if (status === 'CLOSED') {
        expect(res.body.closedAt).toBe(minutes(i + 1).toISOString());
        expect(res.body.resolvedAt).toBe(minutes(3).toISOString());
      }
    }
    const entries = await entriesOf(inc.id);
    expect(entries).toHaveLength(4);
    expect(entries.every((e) => e.type === 'STATUS_CHANGED')).toBe(true);
    expect(entries.map((e) => (e.details as { isRegression: boolean }).isRegression)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(events.filter((e) => e.name === 'incident.status-changed')).toHaveLength(4);
    const closed = events.filter((e) => e.name === 'incident.status-changed').at(-1)!;
    expect(closed.payload).toMatchObject({
      incidentId: inc.id,
      actorId: ic.id,
      number: inc.number,
      from: 'RESOLVED',
      to: 'CLOSED',
      severity: 'SEV3',
    });
  });

  it('TC-3.9-02 MONITORING back to IDENTIFIED is a regression', async () => {
    const inc = await make('MONITORING');
    const res = await post(icAgent, inc.id, { status: 'IDENTIFIED', note: 'new symptoms' });
    expect(res.status).toBe(200);
    const [entry] = await entriesOf(inc.id);
    expect(entry!.details).toEqual({
      from: 'MONITORING',
      to: 'IDENTIFIED',
      isRegression: true,
      note: 'new symptoms',
    });
  });

  it('TC-3.9-03 resolvedAt is cleared on regression and set again on the next resolve; both entries stay', async () => {
    const inc = await make('MONITORING');
    t.clock.set(minutes(1));
    expect((await post(icAgent, inc.id, { status: 'RESOLVED' })).body.resolvedAt).toBe(
      minutes(1).toISOString(),
    );
    t.clock.set(minutes(2));
    const back = await post(icAgent, inc.id, { status: 'MONITORING' });
    expect(back.body.resolvedAt).toBeNull();
    expect((await rowOf(inc.id)).resolvedAt).toBeNull();
    t.clock.set(minutes(3));
    const again = await post(icAgent, inc.id, { status: 'RESOLVED' });
    expect(again.body.resolvedAt).toBe(minutes(3).toISOString());
    expect(await entriesOf(inc.id)).toHaveLength(3);
  });

  it('TC-3.9-04 a skip is 409 INVALID_TRANSITION with from, to and allowed; nothing recorded', async () => {
    const inc = await make('INVESTIGATING');
    const res = await post(icAgent, inc.id, { status: 'RESOLVED' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
    expect(res.body.error.details).toEqual({
      from: 'INVESTIGATING',
      to: 'RESOLVED',
      allowed: ['IDENTIFIED'],
    });
    expect((await rowOf(inc.id)).status).toBe('INVESTIGATING');
    expect(await entriesOf(inc.id)).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it('TC-3.9-05 going back too far, and the same status, are 409 INVALID_TRANSITION', async () => {
    const identified = await make('IDENTIFIED');
    const resolved = await make('RESOLVED');
    for (const [inc, status] of [
      [identified, 'INVESTIGATING'],
      [resolved, 'IDENTIFIED'],
      [identified, 'IDENTIFIED'],
    ] as const) {
      const res = await post(icAgent, inc.id, { status });
      expect(res.status, status).toBe(409);
      expect(res.body.error.code).toBe('INVALID_TRANSITION');
    }
  });

  it('TC-3.9-06 any status change on a CLOSED incident is 409 INCIDENT_CLOSED', async () => {
    const inc = await make('CLOSED');
    const res = await post(icAgent, inc.id, { status: 'MONITORING' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
  });

  it('TC-3.9-07 closing a SEV1 or SEV2 is refused by the gate: 409 POSTMORTEM_REQUIRED', async () => {
    for (const severity of ['SEV1', 'SEV2'] as const) {
      events.length = 0;
      const inc = await make('RESOLVED', severity);
      const res = await post(icAgent, inc.id, { status: 'CLOSED' });
      expect(res.status, severity).toBe(409);
      expect(res.body.error.code).toBe('POSTMORTEM_REQUIRED');
      expect(res.body.error.details).toEqual({ severity, postmortemStatus: null });
      expect((await rowOf(inc.id)).status).toBe('RESOLVED');
      expect(await entriesOf(inc.id)).toHaveLength(0);
      expect(events).toHaveLength(0);
    }
  });

  it('TC-3.9-08 closing a SEV4 works and sets closedAt', async () => {
    const inc = await make('RESOLVED', 'SEV4');
    const res = await post(icAgent, inc.id, { status: 'CLOSED' });
    expect(res.status).toBe(200);
    expect(res.body.closedAt).toEqual(expect.any(String));
  });

  it('TC-3.9-09 a gate that returns ok with a warning still closes; it is called once with (tx, { incidentId, severity })', async () => {
    const gate: PostmortemGate = {
      canClose: vi.fn(async () => ({ ok: true as const, warning: 'POSTMORTEM_UNPUBLISHED' as const })),
    };
    const t2 = createTestApp({ postmortemGate: gate });
    const inc = await make('RESOLVED', 'SEV2');
    const agent = await loginAs(t2.app, ic);
    const res = await post(agent, inc.id, { status: 'CLOSED' });
    expect(res.status).toBe(200);
    expect(gate.canClose).toHaveBeenCalledTimes(1);
    expect(gate.canClose).toHaveBeenCalledWith(expect.anything(), { incidentId: inc.id, severity: 'SEV2' });
  });

  it('the gate is only asked on RESOLVED to CLOSED', async () => {
    const gate: PostmortemGate = { canClose: vi.fn(async () => ({ ok: true as const })) };
    const t2 = createTestApp({ postmortemGate: gate });
    const inc = await make('MONITORING');
    const agent = await loginAs(t2.app, ic);
    await post(agent, inc.id, { status: 'RESOLVED' });
    expect(gate.canClose).not.toHaveBeenCalled();
  });

  it('TC-3.9-10 lowering SEV2 to SEV3 before closing makes the gate allow it (current severity)', async () => {
    const inc = await make('RESOLVED', 'SEV2');
    await icAgent.post(`${API}/incidents/${inc.id}/severity`).send({ severity: 'SEV3' });
    const res = await post(icAgent, inc.id, { status: 'CLOSED' });
    expect(res.status).toBe(200);
  });

  it('TC-3.9-11 a Responder and an Admin without a role get 403', async () => {
    const inc = await make('INVESTIGATING');
    for (const agent of [responderAgent, adminAgent]) {
      const res = await post(agent, inc.id, { status: 'IDENTIFIED' });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    expect((await rowOf(inc.id)).status).toBe('INVESTIGATING');
  });

  it('TC-3.9-12 two concurrent IDENTIFIED to MONITORING requests: one 200, one 409 INVALID_TRANSITION, one entry', async () => {
    const inc = await make('IDENTIFIED');
    const [a, b] = await Promise.all([
      post(icAgent, inc.id, { status: 'MONITORING' }),
      post(icAgent, inc.id, { status: 'MONITORING' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.error.code).toBe('INVALID_TRANSITION');
    expect(await entriesOf(inc.id)).toHaveLength(1);
  });

  it('TC-3.9-13 a concurrent resolve and severity change both succeed; two entries, consistent row', async () => {
    const inc = await make('MONITORING', 'SEV3');
    const [status, severity] = await Promise.all([
      post(icAgent, inc.id, { status: 'RESOLVED' }),
      icAgent.post(`${API}/incidents/${inc.id}/severity`).send({ severity: 'SEV1' }),
    ]);
    expect([status.status, severity.status]).toEqual([200, 200]);
    const row = await rowOf(inc.id);
    expect(row).toMatchObject({ status: 'RESOLVED', severity: 'SEV1' });
    expect(row.resolvedAt).not.toBeNull();
    expect(await entriesOf(inc.id)).toHaveLength(2);
  });

  it('TC-3.9-14 a note over 1000 characters is 400', async () => {
    const inc = await make('INVESTIGATING');
    const res = await post(icAgent, inc.id, { status: 'IDENTIFIED', note: 'n'.repeat(1001) });
    expect(res.status).toBe(400);
  });

  it('TC-3.9-15 logs one info line for the change, without the note', async () => {
    const inc = await make('INVESTIGATING');
    await post(icAgent, inc.id, { status: 'IDENTIFIED', note: 'TOP-SECRET-NOTE' });
    const lines = t.logs.records().filter((r) => r.event === 'incident.status-changed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 30, actorId: ic.id, incidentId: inc.id });
    expect(t.logs.text()).not.toContain('TOP-SECRET-NOTE');
    expect(JSON.stringify(events)).not.toContain('TOP-SECRET-NOTE');
  });

  it('an unknown incident is 404 and no session is 401', async () => {
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await post(icAgent, unknown, { status: 'IDENTIFIED' })).status).toBe(404);
    const anon = await request(app).post(`${API}/incidents/${unknown}/status`).send({ status: 'IDENTIFIED' });
    expect(anon.status).toBe(401);
  });
});
