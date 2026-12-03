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

describe('seed: sample actions (T-2.9)', () => {
  it('TC-2.9-06 sample actions exist once, with entries; one overdue open action; a follow-up on the Resolved incident; none on the Closed one', async () => {
    await seed(prisma, env);
    const first = await prisma.actionItem.count();
    const entries = await prisma.timelineEntry.count({
      where: { type: { in: ['ACTION_CREATED', 'ACTION_UPDATED'] } },
    });
    expect(first).toBeGreaterThan(0);
    await seed(prisma, env);
    expect(await prisma.actionItem.count()).toBe(first);
    expect(
      await prisma.timelineEntry.count({ where: { type: { in: ['ACTION_CREATED', 'ACTION_UPDATED'] } } }),
    ).toBe(entries);

    const monitoring = await prisma.incident.findFirstOrThrow({ where: { status: 'MONITORING' } });
    const onMonitoring = await prisma.actionItem.findMany({ where: { incidentId: monitoring.id } });
    expect(onMonitoring.filter((a) => a.type === 'MITIGATION' && a.status === 'IN_PROGRESS')).toHaveLength(1);
    expect(onMonitoring.filter((a) => a.type === 'MITIGATION' && a.status === 'DONE')).toHaveLength(1);
    const today = new Date().toISOString().slice(0, 10);
    const overdue = onMonitoring.filter(
      (a) => a.status === 'OPEN' && a.dueDate && a.dueDate.toISOString().slice(0, 10) < today,
    );
    expect(overdue).toHaveLength(1);

    const resolved = await prisma.incident.findFirstOrThrow({ where: { status: 'RESOLVED' } });
    const followUps = await prisma.actionItem.findMany({ where: { incidentId: resolved.id } });
    expect(followUps).toHaveLength(1);
    expect(followUps[0]).toMatchObject({ type: 'FOLLOW_UP', status: 'OPEN' });

    const closed = await prisma.incident.findFirstOrThrow({ where: { status: 'CLOSED' } });
    expect(await prisma.actionItem.count({ where: { incidentId: closed.id } })).toBe(0);

    // Every action has its ACTION_CREATED entry (and the DONE and IN_PROGRESS ones an ACTION_UPDATED).
    const all = await prisma.actionItem.findMany();
    const created = await prisma.timelineEntry.findMany({ where: { type: 'ACTION_CREATED' } });
    for (const action of all) {
      expect(
        created.some((e) => (e.details as { actionItemId: string }).actionItemId === action.id),
        action.title,
      ).toBe(true);
    }
    expect(created).toHaveLength(all.length);
  });
});
