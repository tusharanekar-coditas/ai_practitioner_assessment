import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { disconnect, testPrisma, truncateAll } from '../../../../test/helpers/db';
import { createUser } from '../../../../test/helpers/users';

const prisma = testPrisma();

beforeEach(truncateAll);
afterAll(disconnect);

async function newIncident(declaredById: string) {
  return prisma.incident.create({ data: { title: 'T', summary: 's', severity: 'SEV3', declaredById } });
}

describe('participants data model (phase E)', () => {
  it('TC-E.1-01 the table exists and the enum is declared in role order', async () => {
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`;
    expect(tables.map((t) => t.table_name)).toContain('participants');
    const labels = await prisma.$queryRaw<{ enumlabel: string }[]>`
      SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'IncidentRole' ORDER BY e.enumsortorder`;
    expect(labels.map((l) => l.enumlabel)).toEqual(['COMMANDER', 'COMMS_LEAD', 'RESPONDER', 'OBSERVER']);
  });

  it('TC-E.1-02 a user has one row per incident', async () => {
    const u = await createUser();
    const inc = await newIncident(u.id);
    await prisma.participant.create({
      data: { incidentId: inc.id, userId: u.id, role: 'RESPONDER', addedById: u.id },
    });
    await expect(
      prisma.participant.create({
        data: { incidentId: inc.id, userId: u.id, role: 'OBSERVER', addedById: u.id },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('TC-E.1-03 participants_one_commander exists and refuses a second COMMANDER', async () => {
    const [a, b] = [await createUser(), await createUser()];
    const inc = await newIncident(a.id);
    const idx = await prisma.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE tablename = 'participants'`;
    expect(idx.map((i) => i.indexname)).toContain('participants_one_commander');
    await prisma.participant.create({
      data: { incidentId: inc.id, userId: a.id, role: 'COMMANDER', addedById: a.id },
    });
    await expect(
      prisma.participant.create({
        data: { incidentId: inc.id, userId: b.id, role: 'COMMANDER', addedById: b.id },
      }),
    ).rejects.toThrow();
  });

  it('TC-E.1-04 one user can be COMMANDER of two incidents', async () => {
    const u = await createUser();
    const [i1, i2] = [await newIncident(u.id), await newIncident(u.id)];
    await prisma.participant.create({
      data: { incidentId: i1.id, userId: u.id, role: 'COMMANDER', addedById: u.id },
    });
    await prisma.participant.create({
      data: { incidentId: i2.id, userId: u.id, role: 'COMMANDER', addedById: u.id },
    });
    expect(await prisma.participant.count({ where: { userId: u.id, role: 'COMMANDER' } })).toBe(2);
  });
});
