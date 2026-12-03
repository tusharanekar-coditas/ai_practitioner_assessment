import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { seed } from '../../../../prisma/seed';
import { disconnect, testPrisma, truncateAll } from '../../../../test/helpers/db';

const prisma = testPrisma();

const env = {
  SEED_ADMIN_EMAIL: 'first.admin@x.test',
  SEED_ADMIN_PASSWORD: 'admin-seed-password',
  SEED_DEMO_PASSWORD: 'demo-seed-password',
};

const PEOPLE_TYPES = ['PARTICIPANT_JOINED', 'PARTICIPANT_ADDED'] as const;

beforeEach(truncateAll);
afterAll(disconnect);

describe('seed: sample participants (T-1.11)', () => {
  it('TC-1.11-01 every open sample incident has one IC, at most one Comms Lead, a Responder, and matching entries', async () => {
    await seed(prisma, env);
    const open = await prisma.incident.findMany({ where: { status: { not: 'CLOSED' } } });
    expect(open.length).toBeGreaterThan(0);
    for (const incident of open) {
      const rows = await prisma.participant.findMany({ where: { incidentId: incident.id } });
      const count = (role: string) => rows.filter((r) => r.role === role).length;
      expect(count('COMMANDER'), incident.title).toBe(1);
      expect(count('COMMS_LEAD'), incident.title).toBeLessThanOrEqual(1);
      expect(count('RESPONDER'), incident.title).toBeGreaterThanOrEqual(1);

      // Every non-IC participant has the entry the app would have written (join or add).
      const entries = await prisma.timelineEntry.findMany({
        where: { incidentId: incident.id, type: { in: [...PEOPLE_TYPES] } },
      });
      expect(entries, incident.title).toHaveLength(rows.length - 1);
      for (const row of rows.filter((r) => r.role !== 'COMMANDER')) {
        const entry = entries.find((e) => (e.details as { user: { id: string } }).user.id === row.userId);
        expect(entry, `${incident.title}: ${row.userId}`).toBeDefined();
        expect(entry!.type).toBe(row.role === 'COMMS_LEAD' ? 'PARTICIPANT_ADDED' : 'PARTICIPANT_JOINED');
      }
    }
    // At least one sample incident shows every non-IC role.
    const roles = new Set((await prisma.participant.findMany()).map((p) => p.role));
    expect(roles).toEqual(new Set(['COMMANDER', 'COMMS_LEAD', 'RESPONDER', 'OBSERVER']));
  });

  it('TC-1.11-02 running the seed twice leaves the same participant rows and entries', async () => {
    await seed(prisma, env);
    const participants = await prisma.participant.count();
    const entries = await prisma.timelineEntry.count();
    await seed(prisma, env);
    expect(await prisma.participant.count()).toBe(participants);
    expect(await prisma.timelineEntry.count()).toBe(entries);
  });

  it('the CLOSED sample incident keeps only its IC (closed incidents are read-only)', async () => {
    await seed(prisma, env);
    const closed = await prisma.incident.findFirstOrThrow({ where: { status: 'CLOSED' } });
    expect(await prisma.participant.count({ where: { incidentId: closed.id } })).toBe(1);
  });
});
