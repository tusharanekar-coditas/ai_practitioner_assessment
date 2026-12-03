import type { IncidentStatus, Severity } from '@im/shared';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import type { TestAgent } from '../../../../test/helpers/auth';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import type { InsertedIncident } from '../../../../test/helpers/incidents';
import { insertIncident } from '../../../../test/helpers/incidents';
import type { CatalogFixtures } from '../../../../test/helpers/services';
import { createCatalog } from '../../../../test/helpers/services';
import type { TestUser } from '../../../../test/helpers/users';
import { createUser } from '../../../../test/helpers/users';

const t = createTestApp();
const { app, prisma } = t;

let ic: TestUser;
let c: CatalogFixtures;
let outsiderAgent: TestAgent;

beforeEach(async () => {
  await truncateAll();
  ic = await createUser({ name: 'Ida IC' });
  c = await createCatalog();
  outsiderAgent = await loginAs(app, await createUser());
});
afterAll(disconnect);

/** Minute `n` of a fixed hour, so `createdAt` order is the creation order. */
const at = (n: number) => new Date(Date.UTC(2026, 11, 1, 10, n));

interface Spec {
  status?: IncidentStatus;
  severity?: Severity;
  serviceIds?: string[];
}

async function make(n: number, spec: Spec = {}): Promise<InsertedIncident> {
  const status = spec.status ?? 'INVESTIGATING';
  return insertIncident({
    commanderId: ic.id,
    title: `Incident ${n}`,
    createdAt: at(n),
    status,
    severity: spec.severity,
    serviceIds: spec.serviceIds,
    resolvedAt: status === 'RESOLVED' || status === 'CLOSED' ? at(n) : null,
    closedAt: status === 'CLOSED' ? at(n) : null,
  });
}

const numbers = (res: { body: { items: { number: string }[] } }) => res.body.items.map((i) => i.number);

describe('GET /incidents (UC-6)', () => {
  it('TC-3.5-01 lists active incidents first, then the rest, each newest first', async () => {
    const i1 = await make(1, { status: 'RESOLVED' });
    const i2 = await make(2, { status: 'INVESTIGATING' });
    const i3 = await make(3, { status: 'CLOSED' });
    const i4 = await make(4, { status: 'MONITORING' });
    const res = await outsiderAgent.get(`${API}/incidents`);
    expect(res.status).toBe(200);
    expect(numbers(res)).toEqual([i4.number, i2.number, i3.number, i1.number]);
    expect(res.body).toMatchObject({ total: 4, page: 1, pageSize: 20 });
  });

  it('TC-3.5-02 sort=createdAt:asc keeps active first but oldest first inside each group', async () => {
    const i1 = await make(1, { status: 'RESOLVED' });
    const i2 = await make(2, { status: 'INVESTIGATING' });
    const i3 = await make(3, { status: 'CLOSED' });
    const i4 = await make(4, { status: 'MONITORING' });
    const res = await outsiderAgent.get(`${API}/incidents?sort=createdAt:asc`);
    expect(numbers(res)).toEqual([i2.number, i4.number, i1.number, i3.number]);
  });

  it('TC-3.5-03 pages keep the order: every incident once, all active before any inactive', async () => {
    const statuses: IncidentStatus[] = ['INVESTIGATING', 'RESOLVED', 'CLOSED', 'IDENTIFIED', 'MONITORING'];
    for (let n = 1; n <= 25; n++) {
      // A mix of statuses: all odd numbers are active, the even ones cycle through every status.
      await make(n, { status: n % 2 === 0 ? statuses[n % 5]! : 'MONITORING' });
    }
    const all: { number: string; isActive: boolean }[] = [];
    let total = 0;
    for (const page of [1, 2, 3]) {
      const res = await outsiderAgent.get(`${API}/incidents?pageSize=10&page=${page}`);
      expect(res.status).toBe(200);
      total = res.body.total;
      all.push(...res.body.items);
    }
    expect(total).toBe(25);
    expect(all).toHaveLength(25);
    expect(new Set(all.map((i) => i.number)).size).toBe(25);
    const firstInactive = all.findIndex((i) => !i.isActive);
    expect(firstInactive).toBeGreaterThan(0);
    expect(all.slice(firstInactive).every((i) => !i.isActive)).toBe(true);
  });

  it('TC-3.5-04 status filter takes repeated params', async () => {
    const a = await make(1, { status: 'RESOLVED' });
    await make(2, { status: 'INVESTIGATING' });
    const b = await make(3, { status: 'CLOSED' });
    const res = await outsiderAgent.get(`${API}/incidents?status=RESOLVED&status=CLOSED`);
    expect(new Set(numbers(res))).toEqual(new Set([a.number, b.number]));
    const single = await outsiderAgent.get(`${API}/incidents?status=CLOSED`);
    expect(numbers(single)).toEqual([b.number]);
  });

  it('TC-3.5-05 severity filter', async () => {
    const sev1 = await make(1, { severity: 'SEV1' });
    await make(2, { severity: 'SEV3' });
    const res = await outsiderAgent.get(`${API}/incidents?severity=SEV1`);
    expect(numbers(res)).toEqual([sev1.number]);
  });

  it('TC-3.5-06 serviceId matches incidents linked to any of them, without duplicates', async () => {
    const onA = await make(1, { serviceIds: [c.svcA.id] });
    const onB = await make(2, { serviceIds: [c.svcB.id] });
    const onBoth = await make(3, { serviceIds: [c.svcA.id, c.svcB.id] });
    await make(4, { serviceIds: [c.svcC.id] });
    const res = await outsiderAgent.get(`${API}/incidents?serviceId=${c.svcA.id}&serviceId=${c.svcB.id}`);
    expect(numbers(res)).toEqual([onBoth.number, onB.number, onA.number]);
    expect(res.body.total).toBe(3);
  });

  it('TC-3.5-07 an archived service works as a filter', async () => {
    const old = await make(1, { serviceIds: [c.svcOld.id] });
    await make(2, { serviceIds: [c.svcA.id] });
    const res = await outsiderAgent.get(`${API}/incidents?serviceId=${c.svcOld.id}`);
    expect(numbers(res)).toEqual([old.number]);
    expect(res.body.items[0].services[0]).toMatchObject({ name: 'Legacy Reports', isActive: false });
  });

  it('TC-3.5-08 filters combine as an intersection', async () => {
    const hit = await make(1, { status: 'MONITORING', severity: 'SEV2', serviceIds: [c.svcA.id] });
    await make(2, { status: 'MONITORING', severity: 'SEV1', serviceIds: [c.svcA.id] });
    await make(3, { status: 'RESOLVED', severity: 'SEV2', serviceIds: [c.svcA.id] });
    await make(4, { status: 'MONITORING', severity: 'SEV2', serviceIds: [c.svcB.id] });
    const res = await outsiderAgent.get(
      `${API}/incidents?status=MONITORING&severity=SEV2&serviceId=${c.svcA.id}`,
    );
    expect(numbers(res)).toEqual([hit.number]);
  });

  it('TC-3.5-09 invalid filters are 400 VALIDATION_ERROR', async () => {
    for (const qs of ['status=OPEN', 'serviceId=abc', 'pageSize=101', 'sort=title:asc', 'page=0']) {
      const res = await outsiderAgent.get(`${API}/incidents?${qs}`);
      expect(res.status, qs).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('TC-3.5-10 items are IncidentSummary only, with the commander', async () => {
    const inc = await make(1, { serviceIds: [c.svcA.id] });
    const res = await outsiderAgent.get(`${API}/incidents`);
    const item = res.body.items[0];
    expect(Object.keys(item).sort()).toEqual(
      [
        'closedAt',
        'commander',
        'createdAt',
        'id',
        'isActive',
        'number',
        'resolvedAt',
        'services',
        'severity',
        'status',
        'title',
      ].sort(),
    );
    expect(item).toMatchObject({
      id: inc.id,
      commander: { id: ic.id, name: 'Ida IC' },
      services: [{ id: c.svcA.id, name: 'Checkout API', isActive: true }],
    });
  });

  it('TC-3.5-11 the number of queries does not grow with the number of items', async () => {
    const count = async () => {
      const spies = [
        vi.spyOn(prisma, '$queryRaw'),
        vi.spyOn(prisma.incident, 'findMany'),
        vi.spyOn(prisma.participant, 'findMany'),
        vi.spyOn(prisma.user, 'findMany'),
      ];
      await outsiderAgent.get(`${API}/incidents`);
      const calls = spies.reduce((sum, s) => sum + s.mock.calls.length, 0);
      spies.forEach((s) => s.mockRestore());
      return calls;
    };
    for (let n = 1; n <= 3; n++) await make(n, { serviceIds: [c.svcA.id] });
    const few = await count();
    for (let n = 4; n <= 20; n++) await make(n, { serviceIds: [c.svcA.id, c.svcB.id] });
    const many = await count();
    expect(many).toBe(few);
  });

  it('TC-3.5-12 an outsider (no role anywhere) can list', async () => {
    await make(1);
    const res = await outsiderAgent.get(`${API}/incidents`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
  });
});
