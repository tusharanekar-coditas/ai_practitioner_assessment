import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import type { TestAgent } from '../../../../test/helpers/auth';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import type { InsertedIncident } from '../../../../test/helpers/incidents';
import { addParticipant, insertIncident } from '../../../../test/helpers/incidents';
import type { CatalogFixtures } from '../../../../test/helpers/services';
import { createCatalog } from '../../../../test/helpers/services';
import type { TestUser } from '../../../../test/helpers/users';
import { createUser } from '../../../../test/helpers/users';

const t = createTestApp();
const { app, prisma } = t;

let ic: TestUser;
let c: CatalogFixtures;
let participants: Record<'responder' | 'comms' | 'observer' | 'outsider', TestUser>;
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
  c = await createCatalog();
  const roles = {
    responder: await createUser(),
    comms: await createUser(),
    observer: await createUser(),
    outsider: await createUser(),
  };
  agents.ic = await loginAs(app, ic);
  for (const [name, user] of Object.entries(roles)) {
    agents[name as keyof typeof roles] = await loginAs(app, user);
  }
  participants = roles;
  events.length = 0;
  t.clock.set(new Date('2026-12-03T10:00:00.000Z'));
});
afterAll(disconnect);

async function make(opts: {
  serviceIds: string[];
  status?: 'MONITORING' | 'CLOSED';
}): Promise<InsertedIncident> {
  const status = opts.status ?? 'MONITORING';
  const inc = await insertIncident({
    commanderId: ic.id,
    status,
    serviceIds: opts.serviceIds,
    closedAt: status === 'CLOSED' ? new Date() : null,
    resolvedAt: status === 'CLOSED' ? new Date() : null,
  });
  await addParticipant(inc.id, participants.responder.id, 'RESPONDER');
  await addParticipant(inc.id, participants.comms.id, 'COMMS_LEAD');
  await addParticipant(inc.id, participants.observer.id, 'OBSERVER');
  return inc;
}

const put = (agent: TestAgent, id: string, body: unknown) =>
  agent.put(`${API}/incidents/${id}/services`).send(body as object);
const linkIds = async (id: string) =>
  (await prisma.incidentService.findMany({ where: { incidentId: id } })).map((l) => l.serviceId).sort();
const entriesOf = (id: string) => prisma.timelineEntry.findMany({ where: { incidentId: id } });

describe('PUT /incidents/:id/services (UC-4)', () => {
  it('TC-3.10-01 a Responder replaces the services: links, snapshot entry, one event', async () => {
    const inc = await make({ serviceIds: [c.svcA.id, c.svcB.id] });
    const res = await put(agents.responder, inc.id, { serviceIds: [c.svcB.id, c.svcC.id] });
    expect(res.status).toBe(200);
    expect(res.body.services.map((s: { id: string }) => s.id).sort()).toEqual([c.svcB.id, c.svcC.id].sort());
    expect(await linkIds(inc.id)).toEqual([c.svcB.id, c.svcC.id].sort());

    const entries = await entriesOf(inc.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ type: 'SERVICES_CHANGED', actorId: expect.any(String) });
    expect(entries[0]!.details).toEqual({
      added: [{ id: c.svcC.id, name: 'Search' }],
      removed: [{ id: c.svcA.id, name: 'Checkout API' }],
    });

    const updated = events.filter((e) => e.name === 'incident.details-updated');
    expect(updated).toHaveLength(1);
    expect(updated[0]!.payload).toMatchObject({
      incidentId: inc.id,
      number: inc.number,
      fields: ['services'],
      severity: 'SEV3',
      status: 'MONITORING',
    });
  });

  it('TC-3.10-02 the IC can do the same', async () => {
    const inc = await make({ serviceIds: [c.svcA.id] });
    const res = await put(agents.ic, inc.id, { serviceIds: [c.svcA.id, c.svcB.id] });
    expect(res.status).toBe(200);
    expect(await linkIds(inc.id)).toEqual([c.svcA.id, c.svcB.id].sort());
  });

  it('TC-3.10-03 the same set in a different order is a no-op', async () => {
    const inc = await make({ serviceIds: [c.svcA.id, c.svcB.id] });
    const res = await put(agents.ic, inc.id, { serviceIds: [c.svcB.id, c.svcA.id] });
    expect(res.status).toBe(200);
    expect(await entriesOf(inc.id)).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it('TC-3.10-04 an archived service that is already linked may stay', async () => {
    const inc = await make({ serviceIds: [c.svcOld.id] });
    const res = await put(agents.ic, inc.id, { serviceIds: [c.svcOld.id, c.svcA.id] });
    expect(res.status).toBe(200);
    expect(await linkIds(inc.id)).toEqual([c.svcOld.id, c.svcA.id].sort());
  });

  it('TC-3.10-05 adding an archived or unknown service is 400 INVALID_SERVICE', async () => {
    const inc = await make({ serviceIds: [c.svcA.id] });
    const unknown = randomUUID();
    const res = await put(agents.ic, inc.id, { serviceIds: [c.svcA.id, c.svcOld.id, unknown] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_SERVICE');
    expect([...res.body.error.details.serviceIds].sort()).toEqual([c.svcOld.id, unknown].sort());
    expect(await linkIds(inc.id)).toEqual([c.svcA.id]);
    expect(await entriesOf(inc.id)).toHaveLength(0);
  });

  it('TC-3.10-06 an empty list, 21 ids and duplicates are 400 VALIDATION_ERROR', async () => {
    const inc = await make({ serviceIds: [c.svcA.id] });
    for (const serviceIds of [[], Array.from({ length: 21 }, () => randomUUID()), [c.svcA.id, c.svcA.id]]) {
      const res = await put(agents.ic, inc.id, { serviceIds });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('TC-3.10-07 Comms Lead, Observer and an outsider get 403', async () => {
    const inc = await make({ serviceIds: [c.svcA.id] });
    for (const who of ['comms', 'observer', 'outsider'] as const) {
      const res = await put(agents[who], inc.id, { serviceIds: [c.svcB.id] });
      expect(res.status, who).toBe(403);
    }
    expect(await linkIds(inc.id)).toEqual([c.svcA.id]);
  });

  it('TC-3.10-08 a CLOSED incident is 409 INCIDENT_CLOSED', async () => {
    const inc = await make({ serviceIds: [c.svcA.id], status: 'CLOSED' });
    const res = await put(agents.ic, inc.id, { serviceIds: [c.svcB.id] });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INCIDENT_CLOSED');
  });

  it('TC-3.10-09 check order: an outsider adding an archived service gets 403, not INVALID_SERVICE', async () => {
    const inc = await make({ serviceIds: [c.svcA.id] });
    const res = await put(agents.outsider, inc.id, { serviceIds: [c.svcOld.id] });
    expect(res.status).toBe(403);
  });

  it('an unknown incident is 404 and no session is 401', async () => {
    expect((await put(agents.ic, randomUUID(), { serviceIds: [c.svcA.id] })).status).toBe(404);
    const anon = await request(app)
      .put(`${API}/incidents/${randomUUID()}/services`)
      .send({ serviceIds: [c.svcA.id] });
    expect(anon.status).toBe(401);
  });
});
