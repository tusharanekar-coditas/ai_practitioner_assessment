import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import type { TestAgent } from '../../../../test/helpers/auth';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import type { CatalogFixtures } from '../../../../test/helpers/services';
import { createCatalog, createService } from '../../../../test/helpers/services';
import type { Fixtures } from '../../../../test/helpers/users';
import { createFixtures } from '../../../../test/helpers/users';

const t = createTestApp();
const { app, prisma } = t;

let f: Fixtures;
let c: CatalogFixtures;
let admin: TestAgent;
let member: TestAgent;

beforeEach(async () => {
  await truncateAll();
  f = await createFixtures();
  c = await createCatalog();
  admin = await loginAs(app, f.admin);
  member = await loginAs(app, f.member);
  t.logs.lines.length = 0;
});
afterAll(disconnect);

describe('POST /services (UC-9)', () => {
  it('TC-3.1-01 an Admin creates a service: trimmed name, active, not archived', async () => {
    const res = await admin.post(`${API}/services`).send({ name: ' Notifications ', owningTeam: 'Platform' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Notifications',
      owningTeam: 'Platform',
      description: null,
      isActive: true,
      archivedAt: null,
    });
    expect(res.body.id).toEqual(expect.any(String));
  });

  it('stores an optional description (and an empty one as null)', async () => {
    const withText = await admin
      .post(`${API}/services`)
      .send({ name: 'A1', owningTeam: 'T', description: ' Handles A1 ' });
    expect(withText.body.description).toBe('Handles A1');
    const empty = await admin.post(`${API}/services`).send({ name: 'A2', owningTeam: 'T', description: '' });
    expect(empty.body.description).toBeNull();
  });

  it('TC-3.1-02 a name that exists in any case, active or archived, is SERVICE_NAME_TAKEN', async () => {
    for (const name of ['checkout api', 'LEGACY REPORTS']) {
      const res = await admin.post(`${API}/services`).send({ name, owningTeam: 'Payments' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SERVICE_NAME_TAKEN');
    }
  });

  it('TC-3.1-03 a Member gets 403 on every write', async () => {
    const calls = [
      member.post(`${API}/services`).send({ name: 'X', owningTeam: 'T' }),
      member.patch(`${API}/services/${c.svcA.id}`).send({ owningTeam: 'T' }),
      member.post(`${API}/services/${c.svcA.id}/archive`),
      member.post(`${API}/services/${c.svcOld.id}/restore`),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('TC-3.1-04 no session: 401 on read and write', async () => {
    for (const res of [
      await request(app).get(`${API}/services`),
      await request(app).post(`${API}/services`).send({ name: 'X', owningTeam: 'T' }),
    ]) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('validates the body before the role check (400 before 403)', async () => {
    const res = await member.post(`${API}/services`).send({ name: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-3.1-15 two concurrent creates of the same name: one 201, one 409', async () => {
    const send = () => admin.post(`${API}/services`).send({ name: 'Billing', owningTeam: 'Money' });
    const [a, b] = await Promise.all([send(), send()]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.error.code).toBe('SERVICE_NAME_TAKEN');
    expect(await prisma.service.count({ where: { name: 'Billing' } })).toBe(1);
  });

  it('logs the admin action without names', async () => {
    await admin.post(`${API}/services`).send({ name: 'Secret Name', owningTeam: 'T' });
    const record = t.logs.records().find((r) => r.event === 'service.created');
    expect(record).toMatchObject({ actorId: f.admin.id });
    expect(t.logs.text()).not.toContain('Secret Name');
  });
});

describe('PATCH /services/:id (UC-9)', () => {
  it('TC-3.1-05 updates fields and moves updatedAt', async () => {
    const before = await prisma.service.findUniqueOrThrow({ where: { id: c.svcA.id } });
    await new Promise((r) => setTimeout(r, 15));
    const res = await admin.patch(`${API}/services/${c.svcA.id}`).send({ owningTeam: 'Core' });
    expect(res.status).toBe(200);
    expect(res.body.owningTeam).toBe('Core');
    expect(new Date(res.body.updatedAt).getTime()).toBeGreaterThan(before.updatedAt.getTime());
  });

  it('can clear the description with an empty string', async () => {
    await prisma.service.update({ where: { id: c.svcA.id }, data: { description: 'old' } });
    const res = await admin.patch(`${API}/services/${c.svcA.id}`).send({ description: '' });
    expect(res.body.description).toBeNull();
  });

  it("TC-3.1-06 renaming to another service's name in another case is SERVICE_NAME_TAKEN", async () => {
    const res = await admin.patch(`${API}/services/${c.svcA.id}`).send({ name: 'payments gateway' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SERVICE_NAME_TAKEN');
  });

  it('TC-3.1-07 renaming to a different case of its own name is allowed', async () => {
    const res = await admin.patch(`${API}/services/${c.svcA.id}`).send({ name: 'checkout api' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('checkout api');
  });

  it('an empty body is a validation error', async () => {
    const res = await admin.patch(`${API}/services/${c.svcA.id}`).send({});
    expect(res.status).toBe(400);
  });
});

describe('archive and restore (OQ-5)', () => {
  it('TC-3.1-08 archive sets isActive false and archivedAt', async () => {
    const res = await admin.post(`${API}/services/${c.svcA.id}/archive`);
    expect(res.status).toBe(200);
    expect(res.body.isActive).toBe(false);
    expect(res.body.archivedAt).toEqual(expect.any(String));
  });

  it('TC-3.1-09 archiving again is idempotent and keeps archivedAt', async () => {
    const first = await admin.post(`${API}/services/${c.svcA.id}/archive`);
    const second = await admin.post(`${API}/services/${c.svcA.id}/archive`);
    expect(second.status).toBe(200);
    expect(second.body.archivedAt).toBe(first.body.archivedAt);
  });

  it('TC-3.1-10 restore clears archivedAt; restoring again changes nothing', async () => {
    const first = await admin.post(`${API}/services/${c.svcOld.id}/restore`);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ isActive: true, archivedAt: null });
    const second = await admin.post(`${API}/services/${c.svcOld.id}/restore`);
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ isActive: true, archivedAt: null });
  });

  it('TC-3.1-11 unknown service is 404, a malformed id is 400', async () => {
    const unknown = randomUUID();
    expect((await admin.patch(`${API}/services/${unknown}`).send({ owningTeam: 'T' })).status).toBe(404);
    expect((await admin.post(`${API}/services/${unknown}/archive`)).status).toBe(404);
    expect((await admin.post(`${API}/services/${unknown}/restore`)).status).toBe(404);
    const bad = await admin.patch(`${API}/services/abc`).send({ owningTeam: 'T' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('a Member on an unknown service gets 404 before 403 (contract C1)', async () => {
    const res = await member.post(`${API}/services/${randomUUID()}/archive`);
    expect(res.status).toBe(404);
  });

  it('TC-3.1-12 there is no DELETE route', async () => {
    const res = await admin.delete(`${API}/services/${c.svcA.id}`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(await prisma.service.count()).toBe(4);
  });
});

describe('GET /services (UC-9)', () => {
  it('TC-3.1-13 defaults to active services by name; ARCHIVED and ALL filter', async () => {
    const names = (res: { body: { items: { name: string }[] } }) => res.body.items.map((s) => s.name);
    const active = await member.get(`${API}/services`);
    expect(active.status).toBe(200);
    expect(names(active)).toEqual(['Checkout API', 'Payments Gateway', 'Search']);
    expect(active.body).toMatchObject({ total: 3, page: 1, pageSize: 20 });
    expect(names(await member.get(`${API}/services?status=ARCHIVED`))).toEqual(['Legacy Reports']);
    expect(names(await member.get(`${API}/services?status=ALL`))).toEqual([
      'Checkout API',
      'Legacy Reports',
      'Payments Gateway',
      'Search',
    ]);
  });

  it('orders by name ignoring case', async () => {
    await createService({ name: 'alpha' });
    await createService({ name: 'Zulu' });
    const res = await member.get(`${API}/services?status=ALL`);
    expect(res.body.items.map((s: { name: string }) => s.name)).toEqual([
      'alpha',
      'Checkout API',
      'Legacy Reports',
      'Payments Gateway',
      'Search',
      'Zulu',
    ]);
  });

  it('TC-3.1-14 q matches the name, case-insensitively and literally', async () => {
    await createService({ name: '100%_done' });
    const res = await member.get(`${API}/services?q=CHECK`);
    expect(res.body.items.map((s: { name: string }) => s.name)).toEqual(['Checkout API']);
    const wildcard = await member.get(`${API}/services?q=${encodeURIComponent('%')}`);
    expect(wildcard.body.items.map((s: { name: string }) => s.name)).toEqual(['100%_done']);
  });

  it('paginates with a total', async () => {
    const res = await member.get(`${API}/services?status=ALL&pageSize=2&page=2`);
    expect(res.body.items.map((s: { name: string }) => s.name)).toEqual(['Payments Gateway', 'Search']);
    expect(res.body.total).toBe(4);
  });

  it('rejects an unknown status filter', async () => {
    const res = await member.get(`${API}/services?status=DELETED`);
    expect(res.status).toBe(400);
  });

  it('exposes findActiveByIds: active services only', async () => {
    const rows = await prisma.$transaction((tx) =>
      t.services.servicesService.findActiveByIds(tx, [c.svcA.id, c.svcOld.id, randomUUID()]),
    );
    expect(rows.map((r) => r.id)).toEqual([c.svcA.id]);
  });
});
