import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import type { TestAgent } from '../../../../test/helpers/auth';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { declareAs } from '../../../../test/helpers/incidents';
import type { CatalogFixtures } from '../../../../test/helpers/services';
import { createCatalog } from '../../../../test/helpers/services';
import type { TestUser } from '../../../../test/helpers/users';
import { createUser } from '../../../../test/helpers/users';

const t = createTestApp();
const { app, prisma } = t;

let ic: TestUser;
let admin: TestUser;
let c: CatalogFixtures;
let icAgent: TestAgent;

const events: { name: string; payload: Record<string, unknown> }[] = [];
for (const name of ['incident.declared', 'timeline.entry-created'] as const) {
  t.eventBus.on(name, (payload) => {
    events.push({ name, payload: payload as unknown as Record<string, unknown> });
  });
}

beforeEach(async () => {
  await truncateAll();
  ic = await createUser({ name: 'Ida IC' });
  admin = await createUser({ role: 'ADMIN', name: 'Ada Admin' });
  c = await createCatalog();
  icAgent = await loginAs(app, ic);
  events.length = 0;
  t.logs.lines.length = 0;
  t.clock.set(new Date('2026-12-03T10:00:00.000Z'));
});
afterAll(disconnect);

const nothingCreated = async () => {
  expect(await prisma.incident.count()).toBe(0);
  expect(await prisma.participant.count()).toBe(0);
  expect(await prisma.incidentService.count()).toBe(0);
  expect(await prisma.timelineEntry.count()).toBe(0);
  expect(events).toHaveLength(0);
};

describe('POST /incidents (UC-1)', () => {
  it('TC-3.3-01 creates the incident as INVESTIGATING with the next number, services and the declarer as IC', async () => {
    const res = await declareAs(icAgent, {
      title: '  Checkout down ',
      severity: 'SEV2',
      summary: 'Payments fail',
      serviceIds: [c.svcA.id, c.svcB.id],
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      number: 'INC-0001',
      title: 'Checkout down',
      summary: 'Payments fail',
      severity: 'SEV2',
      status: 'INVESTIGATING',
      isActive: true,
      createdAt: '2026-12-03T10:00:00.000Z',
      resolvedAt: null,
      closedAt: null,
      commander: { id: ic.id, name: 'Ida IC' },
      declaredBy: { id: ic.id, name: 'Ida IC' },
      viewer: { role: 'COMMANDER', canChangeSeverity: true, canChangeStatus: true, canEdit: true },
    });
    expect(res.body.services.map((s: { name: string }) => s.name)).toEqual([
      'Checkout API',
      'Payments Gateway',
    ]);
    expect(res.body.services[0]).toMatchObject({ isActive: true });
    expect(res.body.viewer.allowedNextStatuses).toEqual(['IDENTIFIED']);
  });

  it('TC-3.3-02 writes one COMMANDER, the service links and exactly one INCIDENT_DECLARED entry', async () => {
    const res = await declareAs(icAgent, {
      title: 'Checkout down',
      severity: 'SEV2',
      summary: 'Payments fail',
      serviceIds: [c.svcA.id, c.svcB.id],
    });
    const id = res.body.id as string;

    const participants = await prisma.participant.findMany({ where: { incidentId: id } });
    expect(participants).toHaveLength(1);
    expect(participants[0]).toMatchObject({ userId: ic.id, role: 'COMMANDER' });
    expect(await prisma.incidentService.count({ where: { incidentId: id } })).toBe(2);

    const entries = await prisma.timelineEntry.findMany({ where: { incidentId: id } });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ type: 'INCIDENT_DECLARED', actorId: ic.id });
    expect(entries[0]!.details).toEqual({
      title: 'Checkout down',
      severity: 'SEV2',
      status: 'INVESTIGATING',
      summary: 'Payments fail',
      services: [
        { id: c.svcA.id, name: 'Checkout API' },
        { id: c.svcB.id, name: 'Payments Gateway' },
      ],
      commander: { id: ic.id, name: 'Ida IC' },
    });
  });

  it('TC-3.3-03 emits incident.declared once, plus timeline.entry-created, with no free text', async () => {
    const res = await declareAs(icAgent, {
      title: 'Very secret title',
      summary: 'Very secret summary',
      serviceIds: [c.svcA.id],
    });
    const declared = events.filter((e) => e.name === 'incident.declared');
    expect(declared).toHaveLength(1);
    expect(declared[0]!.payload).toEqual({
      incidentId: res.body.id,
      actorId: ic.id,
      occurredAt: '2026-12-03T10:00:00.000Z',
      number: 'INC-0001',
      severity: 'SEV3',
      status: 'INVESTIGATING',
    });
    expect(events.filter((e) => e.name === 'timeline.entry-created')).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain('secret');
  });

  it('TC-3.3-04 an Admin can declare too', async () => {
    const adminAgent = await loginAs(app, admin);
    const res = await declareAs(adminAgent, { serviceIds: [c.svcA.id] });
    expect(res.status).toBe(201);
    expect(res.body.commander.id).toBe(admin.id);
  });

  it('TC-3.3-05 no session is 401', async () => {
    const res = await request(app)
      .post(`${API}/incidents`)
      .send({ title: 't', severity: 'SEV3', summary: 's', serviceIds: [c.svcA.id] });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('TC-3.3-06 invalid input is 400 VALIDATION_ERROR and nothing is created', async () => {
    const ids = (n: number) => Array.from({ length: n }, () => randomUUID());
    const bad = [
      { title: undefined, serviceIds: [c.svcA.id] },
      { serviceIds: [] as string[] },
      { serviceIds: ids(21) },
      { serviceIds: [c.svcA.id, c.svcA.id] },
      { severity: 'SEV9', serviceIds: [c.svcA.id] },
    ];
    for (const body of bad) {
      const res = await declareAs(icAgent, body as never);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    await nothingCreated();
  });

  it('TC-3.3-07 an unknown or archived service is 400 INVALID_SERVICE listing the bad IDs', async () => {
    const unknown = randomUUID();
    const res = await declareAs(icAgent, { serviceIds: [c.svcA.id, unknown, c.svcOld.id] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_SERVICE');
    expect([...res.body.error.details.serviceIds].sort()).toEqual([c.svcOld.id, unknown].sort());
    await nothingCreated();
  });

  it('TC-3.3-08 ten parallel declares get ten distinct numbers', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        declareAs(icAgent, { title: `Incident ${i}`, serviceIds: [c.svcA.id] }),
      ),
    );
    expect(results.every((r) => r.status === 201)).toBe(true);
    const numbers = results.map((r) => r.body.number as string);
    expect(new Set(numbers).size).toBe(10);
  });

  it('TC-3.3-09 / TC-3.3-10 a failure while recording leaves nothing behind, and its number is never reused', async () => {
    const first = await declareAs(icAgent, { serviceIds: [c.svcA.id] });
    expect(first.body.number).toBe('INC-0001');
    events.length = 0;

    const spy = vi.spyOn(t.services.timelineService, 'record').mockRejectedValueOnce(new Error('boom'));
    const failed = await declareAs(icAgent, { serviceIds: [c.svcA.id] });
    expect(failed.status).toBe(500);
    spy.mockRestore();

    // Only the first incident exists: one row each, and no event for the failed one.
    expect(await prisma.incident.count()).toBe(1);
    expect(await prisma.participant.count()).toBe(1);
    expect(await prisma.incidentService.count()).toBe(1);
    expect(await prisma.timelineEntry.count()).toBe(1);
    expect(events).toHaveLength(0);

    const next = await declareAs(icAgent, { serviceIds: [c.svcA.id] });
    expect(next.status).toBe(201);
    // Gaps are allowed: the number is higher than every earlier one, and the lost number is not reused.
    expect(Number((next.body.number as string).slice(4))).toBeGreaterThan(2);
  });

  it('TC-3.3-11 the summary text never appears in the logs', async () => {
    await declareAs(icAgent, { summary: 'TOP-SECRET-SUMMARY-TEXT', serviceIds: [c.svcA.id] });
    expect(t.logs.text()).not.toContain('TOP-SECRET-SUMMARY-TEXT');
  });
});
