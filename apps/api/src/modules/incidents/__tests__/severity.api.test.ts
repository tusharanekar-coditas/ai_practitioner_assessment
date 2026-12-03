import { randomUUID } from 'node:crypto';
import type { IncidentStatus, Severity } from '@im/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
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
let roleUsers: Record<'responder' | 'comms' | 'observer', TestUser>;
const agents: Record<'ic' | 'responder' | 'comms' | 'observer' | 'outsider' | 'admin', TestAgent> =
  {} as never;

const events: { name: string; payload: Record<string, unknown> }[] = [];
for (const name of ['incident.severity-changed', 'timeline.entry-created'] as const) {
  t.eventBus.on(name, (payload) => {
    events.push({ name, payload: payload as unknown as Record<string, unknown> });
  });
}

beforeEach(async () => {
  await truncateAll();
  ic = await createUser({ name: 'Ida IC' });
  const [responder, comms, observer, outsider, admin] = [
    await createUser(),
    await createUser(),
    await createUser(),
    await createUser(),
    await createUser({ role: 'ADMIN' }),
  ];
  agents.ic = await loginAs(app, ic);
  agents.responder = await loginAs(app, responder);
  agents.comms = await loginAs(app, comms);
  agents.observer = await loginAs(app, observer);
  agents.outsider = await loginAs(app, outsider);
  agents.admin = await loginAs(app, admin);
  roleUsers = { responder, comms, observer };
  events.length = 0;
  t.logs.lines.length = 0;
  t.clock.set(new Date('2026-12-03T10:00:00.000Z'));
});
afterAll(disconnect);

async function make(
  severity: Severity = 'SEV2',
  status: IncidentStatus = 'MONITORING',
): Promise<InsertedIncident> {
  const inc = await insertIncident({
    commanderId: ic.id,
    severity,
    status,
    resolvedAt: status === 'RESOLVED' || status === 'CLOSED' ? new Date() : null,
    closedAt: status === 'CLOSED' ? new Date() : null,
  });
  await addParticipant(inc.id, roleUsers.responder.id, 'RESPONDER');
  await addParticipant(inc.id, roleUsers.comms.id, 'COMMS_LEAD');
  await addParticipant(inc.id, roleUsers.observer.id, 'OBSERVER');
  return inc;
}

const post = (agent: TestAgent, id: string, body: unknown) =>
  agent.post(`${API}/incidents/${id}/severity`).send(body as object);
const entriesOf = (id: string) => prisma.timelineEntry.findMany({ where: { incidentId: id } });

describe('POST /incidents/:id/severity (UC-2)', () => {
  it('TC-3.8-01 the IC changes severity: updated, one SEVERITY_CHANGED entry with the note, one event', async () => {
    const inc = await make('SEV2');
    const res = await post(agents.ic, inc.id, { severity: 'SEV1', note: 'customer reports' });
    expect(res.status).toBe(200);
    expect(res.body.severity).toBe('SEV1');
    expect(res.body.viewer.role).toBe('COMMANDER');

    const entries = await entriesOf(inc.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ type: 'SEVERITY_CHANGED', actorId: ic.id });
    expect(entries[0]!.details).toEqual({ from: 'SEV2', to: 'SEV1', note: 'customer reports' });

    const changed = events.filter((e) => e.name === 'incident.severity-changed');
    expect(changed).toHaveLength(1);
    expect(changed[0]!.payload).toEqual({
      incidentId: inc.id,
      actorId: ic.id,
      occurredAt: '2026-12-03T10:00:00.000Z',
      number: inc.number,
      from: 'SEV2',
      to: 'SEV1',
      status: 'MONITORING',
    });
    expect(events.filter((e) => e.name === 'timeline.entry-created')).toHaveLength(1);
  });

  it('TC-3.8-02 without a note the entry details have no note key', async () => {
    const inc = await make('SEV2');
    await post(agents.ic, inc.id, { severity: 'SEV3' });
    const [entry] = await entriesOf(inc.id);
    expect(entry!.details).toEqual({ from: 'SEV2', to: 'SEV3' });
  });

  it('TC-3.8-03 the same severity is a no-op: 200, nothing recorded', async () => {
    const inc = await make('SEV2');
    const before = await prisma.incident.findUniqueOrThrow({ where: { id: inc.id } });
    const res = await post(agents.ic, inc.id, { severity: 'SEV2', note: 'same' });
    expect(res.status).toBe(200);
    expect(res.body.severity).toBe('SEV2');
    expect(await entriesOf(inc.id)).toHaveLength(0);
    expect(events).toHaveLength(0);
    const after = await prisma.incident.findUniqueOrThrow({ where: { id: inc.id } });
    expect(after.updatedAt).toEqual(before.updatedAt);
  });

  it('TC-3.8-04 severity can change on a RESOLVED incident', async () => {
    const inc = await make('SEV2', 'RESOLVED');
    const res = await post(agents.ic, inc.id, { severity: 'SEV3' });
    expect(res.status).toBe(200);
    expect(res.body.severity).toBe('SEV3');
  });

  it('TC-3.8-05 Responder, Comms Lead, Observer, outsider and Admin without a role get 403', async () => {
    const inc = await make('SEV2');
    for (const who of ['responder', 'comms', 'observer', 'outsider', 'admin'] as const) {
      const res = await post(agents[who], inc.id, { severity: 'SEV1' });
      expect(res.status, who).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: inc.id } })).severity).toBe('SEV2');
    expect(await entriesOf(inc.id)).toHaveLength(0);
  });

  it('TC-3.8-06 a CLOSED incident is 409 INCIDENT_CLOSED', async () => {
    const inc = await make('SEV4', 'CLOSED');
    const res = await post(agents.ic, inc.id, { severity: 'SEV1' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
  });

  it('TC-3.8-07 unknown UUID is 404, a readable number as id is 400, a bad severity is 400', async () => {
    const inc = await make();
    expect((await post(agents.ic, randomUUID(), { severity: 'SEV1' })).status).toBe(404);
    expect((await post(agents.ic, 'INC-0001', { severity: 'SEV1' })).status).toBe(400);
    const bad = await post(agents.ic, inc.id, { severity: 'X' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-3.8-08 check order: an invalid body on an unknown incident is 400, not 404', async () => {
    const res = await post(agents.outsider, randomUUID(), { severity: 'nope' });
    expect(res.status).toBe(400);
  });

  it('TC-3.8-09 check order: an outsider on a CLOSED incident gets 403, not 409', async () => {
    const inc = await make('SEV4', 'CLOSED');
    const res = await post(agents.outsider, inc.id, { severity: 'SEV1' });
    expect(res.status).toBe(403);
  });

  it('TC-3.8-10 logs one info line with event, actorId and incidentId, and never the note', async () => {
    const inc = await make('SEV2');
    await post(agents.ic, inc.id, { severity: 'SEV1', note: 'TOP-SECRET-NOTE' });
    const lines = t.logs.records().filter((r) => r.event === 'incident.severity-changed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 30, actorId: ic.id, incidentId: inc.id });
    expect(t.logs.text()).not.toContain('TOP-SECRET-NOTE');
  });

  it('TC-3.8-11 the event payload has no note', async () => {
    const inc = await make('SEV2');
    await post(agents.ic, inc.id, { severity: 'SEV1', note: 'TOP-SECRET-NOTE' });
    expect(JSON.stringify(events.map((e) => e.payload))).not.toContain('TOP-SECRET-NOTE');
  });

  it('no session is 401', async () => {
    const inc = await make();
    const res = await request(app).post(`${API}/incidents/${inc.id}/severity`).send({
      severity: 'SEV1',
    });
    expect(res.status).toBe(401);
  });
});
