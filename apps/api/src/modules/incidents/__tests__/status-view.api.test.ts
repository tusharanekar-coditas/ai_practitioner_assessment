import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { insertIncident } from '../../../../test/helpers/incidents';
import type { CatalogFixtures } from '../../../../test/helpers/services';
import { createCatalog } from '../../../../test/helpers/services';
import type { TestUser } from '../../../../test/helpers/users';
import { createUser } from '../../../../test/helpers/users';

const { services } = createTestApp();
const incidents = services.incidentService;

let ic: TestUser;
let c: CatalogFixtures;

const NOW = new Date('2026-12-03T12:00:00.000Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

beforeEach(async () => {
  await truncateAll();
  ic = await createUser();
  c = await createCatalog();
});
afterAll(disconnect);

describe('incidentService.listForStatusView (COM-3)', () => {
  it('TC-3.12-01 ACTIVE lists only active statuses, newest first, with service refs', async () => {
    const old = await insertIncident({
      commanderId: ic.id,
      status: 'INVESTIGATING',
      createdAt: hoursAgo(5),
      serviceIds: [c.svcA.id, c.svcB.id],
    });
    const recent = await insertIncident({
      commanderId: ic.id,
      status: 'MONITORING',
      createdAt: hoursAgo(1),
      serviceIds: [c.svcC.id],
    });
    await insertIncident({ commanderId: ic.id, status: 'RESOLVED', resolvedAt: hoursAgo(1) });
    await insertIncident({ commanderId: ic.id, status: 'CLOSED', closedAt: hoursAgo(1) });

    const page = await incidents.listForStatusView({ section: 'ACTIVE', page: 1, pageSize: 20 });
    expect(page.total).toBe(2);
    expect(page.items.map((i) => i.id)).toEqual([recent.id, old.id]);
    expect(page.items[0]).toMatchObject({
      number: recent.number,
      status: 'MONITORING',
      services: [{ id: c.svcC.id, name: 'Search' }],
    });
    expect(page.items[1]!.services).toEqual([
      { id: c.svcA.id, name: 'Checkout API' },
      { id: c.svcB.id, name: 'Payments Gateway' },
    ]);
  });

  it('TC-3.12-02 RECENTLY_RESOLVED keeps RESOLVED incidents resolved within the window', async () => {
    const recent = await insertIncident({ commanderId: ic.id, status: 'RESOLVED', resolvedAt: hoursAgo(2) });
    await insertIncident({ commanderId: ic.id, status: 'RESOLVED', resolvedAt: hoursAgo(30) });
    await insertIncident({
      commanderId: ic.id,
      status: 'CLOSED',
      resolvedAt: hoursAgo(1),
      closedAt: hoursAgo(1),
    });
    const page = await incidents.listForStatusView({
      section: 'RECENTLY_RESOLVED',
      resolvedSince: hoursAgo(24),
      page: 1,
      pageSize: 20,
    });
    expect(page.items.map((i) => i.id)).toEqual([recent.id]);
    expect(page.total).toBe(1);
    expect(page.items[0]!.resolvedAt).toEqual(hoursAgo(2));
  });

  it('TC-3.12-03 paginates with the right page and total', async () => {
    const ids: string[] = [];
    for (let h = 1; h <= 3; h++) {
      ids.push(
        (await insertIncident({ commanderId: ic.id, status: 'MONITORING', createdAt: hoursAgo(h) })).id,
      );
    }
    const page2 = await incidents.listForStatusView({ section: 'ACTIVE', page: 2, pageSize: 1 });
    expect(page2).toMatchObject({ total: 3, page: 2, pageSize: 1 });
    expect(page2.items.map((i) => i.id)).toEqual([ids[1]]);
  });

  it('RECENTLY_RESOLVED without resolvedSince is a programming error', async () => {
    await expect(
      incidents.listForStatusView({ section: 'RECENTLY_RESOLVED', page: 1, pageSize: 1 }),
    ).rejects.toThrow('resolvedSince');
  });
});
