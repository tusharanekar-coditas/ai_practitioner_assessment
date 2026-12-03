import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { seed } from '../../../../prisma/seed';
import { disconnect, testPrisma, truncateAll } from '../../../../test/helpers/db';

const prisma = testPrisma();

const env = {
  SEED_ADMIN_EMAIL: 'first.admin@x.test',
  SEED_ADMIN_PASSWORD: 'admin-seed-password',
  SEED_DEMO_PASSWORD: 'demo-seed-password',
};

beforeEach(truncateAll);
afterAll(disconnect);

describe('seed: sample catalog and incidents (UC-10)', () => {
  it('TC-3.13-01 seeds 6 services (1 archived) and 6 incidents covering all statuses, each with one IC and a matching timeline', async () => {
    await seed(prisma, env);

    const services = await prisma.service.findMany();
    expect(services).toHaveLength(6);
    expect(services.filter((s) => !s.isActive).map((s) => s.name)).toEqual(['Legacy Reports']);

    const incidents = await prisma.incident.findMany({ orderBy: { seq: 'asc' } });
    expect(incidents).toHaveLength(6);
    expect(new Set(incidents.map((i) => i.status))).toEqual(
      new Set(['INVESTIGATING', 'IDENTIFIED', 'MONITORING', 'RESOLVED', 'CLOSED']),
    );

    for (const incident of incidents) {
      const commanders = await prisma.participant.findMany({
        where: { incidentId: incident.id, role: 'COMMANDER' },
      });
      expect(commanders, incident.title).toHaveLength(1);

      const entries = await prisma.timelineEntry.findMany({
        // The people step adds its own entries (people TC-1.11-01); this test looks at the incident's own.
        where: { incidentId: incident.id, type: { in: ['INCIDENT_DECLARED', 'STATUS_CHANGED'] } },
        orderBy: [{ occurredAt: 'asc' }, { recordedAt: 'asc' }, { seq: 'asc' }],
      });
      expect(entries[0]!.type, incident.title).toBe('INCIDENT_DECLARED');
      const statusEntries = entries.filter((e) => e.type === 'STATUS_CHANGED');
      expect(entries).toHaveLength(1 + statusEntries.length);
      const last = statusEntries.at(-1)?.details as { to: string } | undefined;
      // An incident still INVESTIGATING has no status entry; every other one ends on its current status.
      expect(last?.to ?? 'INVESTIGATING', incident.title).toBe(incident.status);
      expect(entries[0]!.occurredAt.getTime()).toBe(incident.createdAt.getTime());
    }
  });

  it('TC-3.13-02 seeding twice leaves 6 services, 6 incidents and no extra entries', async () => {
    await seed(prisma, env);
    const entries = await prisma.timelineEntry.count();
    await seed(prisma, env);
    expect(await prisma.service.count()).toBe(6);
    expect(await prisma.incident.count()).toBe(6);
    expect(await prisma.participant.count({ where: { role: 'COMMANDER' } })).toBe(6);
    expect(await prisma.timelineEntry.count()).toBe(entries);
    // The archived service stays archived.
    expect(await prisma.service.count({ where: { isActive: false } })).toBe(1);
  });

  it('TC-3.13-03 the seeded CLOSED incident is SEV4 with resolvedAt and closedAt set', async () => {
    await seed(prisma, env);
    const closed = await prisma.incident.findFirstOrThrow({ where: { status: 'CLOSED' } });
    expect(closed.severity).toBe('SEV4');
    expect(closed.resolvedAt).not.toBeNull();
    expect(closed.closedAt).not.toBeNull();
    expect(closed.closedAt!.getTime()).toBeGreaterThan(closed.resolvedAt!.getTime());
  });

  it('keeps the archived service linked to its incident', async () => {
    await seed(prisma, env);
    const legacy = await prisma.service.findFirstOrThrow({ where: { name: 'Legacy Reports' } });
    expect(await prisma.incidentService.count({ where: { serviceId: legacy.id } })).toBe(1);
  });
});
