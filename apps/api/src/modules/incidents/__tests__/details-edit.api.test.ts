import { randomUUID } from 'node:crypto';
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
let people: Record<'responder' | 'comms' | 'observer' | 'outsider', TestUser>;
const agents: Record<'ic' | 'responder' | 'comms' | 'observer' | 'outsider', TestAgent> = {} as never;

const events: { name: string; payload: Record<string, unknown> }[] = [];
for (const name of ['incident.details-updated', 'timeline.entry-created'] as const) {
  t.eventBus.on(name, (payload) => {
    events.push({ name, payload: payload as unknown as Record<string, unknown> });
  });
}

beforeEach(async () => {
  await truncateAll();
  ic = await createUser();
  people = {
    responder: await createUser(),
    comms: await createUser(),
    observer: await createUser(),
    outsider: await createUser(),
  };
  agents.ic = await loginAs(app, ic);
  for (const [name, user] of Object.entries(people)) {
    agents[name as keyof typeof people] = await loginAs(app, user);
  }
  events.length = 0;
  t.clock.set(new Date('2026-12-03T10:00:00.000Z'));
});
afterAll(disconnect);

async function make(status: 'MONITORING' | 'CLOSED' = 'MONITORING'): Promise<InsertedIncident> {
  const inc = await insertIncident({
    commanderId: ic.id,
    status,
    title: 'Old title',
    summary: 'Old summary',
    resolvedAt: status === 'CLOSED' ? new Date() : null,
    closedAt: status === 'CLOSED' ? new Date() : null,
  });
  await addParticipant(inc.id, people.responder.id, 'RESPONDER');
  await addParticipant(inc.id, people.comms.id, 'COMMS_LEAD');
  await addParticipant(inc.id, people.observer.id, 'OBSERVER');
  return inc;
}

const patch = (agent: TestAgent, id: string, body: unknown) =>
  agent.patch(`${API}/incidents/${id}`).send(body as object);
const entriesOf = (id: string) => prisma.timelineEntry.findMany({ where: { incidentId: id } });

describe('PATCH /incidents/:id (UC-5)', () => {
  it('TC-3.11-01 a Responder changes the title: one entry with from/to, event fields [title]', async () => {
    const inc = await make();
    const res = await patch(agents.responder, inc.id, { title: ' New ' });
    expect(res.status).toBe(200);
    expect(res.body.title).toBe('New');
    const entries = await entriesOf(inc.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ type: 'INCIDENT_DETAILS_CHANGED' });
    expect(entries[0]!.details).toEqual({ changes: { title: { from: 'Old title', to: 'New' } } });
    const updated = events.filter((e) => e.name === 'incident.details-updated');
    expect(updated).toHaveLength(1);
    expect(updated[0]!.payload).toMatchObject({ incidentId: inc.id, fields: ['title'], number: inc.number });
  });

  it('TC-3.11-02 the IC changes both: one entry with both, fields [title, summary]', async () => {
    const inc = await make();
    const res = await patch(agents.ic, inc.id, { title: 'T2', summary: 'S2' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ title: 'T2', summary: 'S2' });
    const entries = await entriesOf(inc.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.details).toEqual({
      changes: {
        title: { from: 'Old title', to: 'T2' },
        summary: { from: 'Old summary', to: 'S2' },
      },
    });
    const updated = events.find((e) => e.name === 'incident.details-updated')!;
    expect(updated.payload.fields).toEqual(['title', 'summary']);
  });

  it('TC-3.11-03 an unchanged title next to a new summary records only the summary', async () => {
    const inc = await make();
    await patch(agents.ic, inc.id, { title: 'Old title', summary: 'new text' });
    const [entry] = await entriesOf(inc.id);
    expect(entry!.details).toEqual({ changes: { summary: { from: 'Old summary', to: 'new text' } } });
    const updated = events.find((e) => e.name === 'incident.details-updated')!;
    expect(updated.payload.fields).toEqual(['summary']);
  });

  it('TC-3.11-04 values equal to the current ones (after trim) are a no-op', async () => {
    const inc = await make();
    const res = await patch(agents.ic, inc.id, { title: '  Old title ', summary: 'Old summary' });
    expect(res.status).toBe(200);
    expect(await entriesOf(inc.id)).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it('TC-3.11-05 an empty body and a 201-char title are 400 VALIDATION_ERROR', async () => {
    const inc = await make();
    for (const body of [{}, { title: 't'.repeat(201) }]) {
      const res = await patch(agents.ic, inc.id, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('TC-3.11-06 Comms Lead, Observer and an outsider get 403', async () => {
    const inc = await make();
    for (const who of ['comms', 'observer', 'outsider'] as const) {
      const res = await patch(agents[who], inc.id, { title: 'Hijacked' });
      expect(res.status, who).toBe(403);
    }
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: inc.id } })).title).toBe('Old title');
  });

  it('TC-3.11-07 a CLOSED incident is 409 INCIDENT_CLOSED', async () => {
    const inc = await make('CLOSED');
    const res = await patch(agents.ic, inc.id, { title: 'Late edit' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
  });

  it('TC-3.11-08 the event payload carries no title or summary text', async () => {
    const inc = await make();
    await patch(agents.ic, inc.id, { title: 'TOP-SECRET-TITLE', summary: 'TOP-SECRET-SUMMARY' });
    const payloads = JSON.stringify(
      events.filter((e) => e.name === 'incident.details-updated').map((e) => e.payload),
    );
    expect(payloads).not.toContain('TOP-SECRET');
    expect(t.logs.text()).not.toContain('TOP-SECRET');
  });

  it('an unknown incident is 404 and no session is 401', async () => {
    expect((await patch(agents.ic, randomUUID(), { title: 'x' })).status).toBe(404);
    const anon = await request(app).patch(`${API}/incidents/${randomUUID()}`).send({ title: 'x' });
    expect(anon.status).toBe(401);
  });
});
