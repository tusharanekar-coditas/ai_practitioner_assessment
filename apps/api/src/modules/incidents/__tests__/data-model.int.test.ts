import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { disconnect, testPrisma, truncateAll } from '../../../../test/helpers/db';
import { createUser } from '../../../../test/helpers/users';

const prisma = testPrisma();

beforeEach(truncateAll);
afterAll(disconnect);

async function insertIncident(declaredById: string, title = 'Test incident') {
  return prisma.incident.create({
    data: { title, summary: 's', severity: 'SEV3', declaredById },
  });
}

describe('incidents data model', () => {
  it('TC-1.5-01 migrations create the incidents tables and the number sequence', async () => {
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`;
    expect(tables.map((t) => t.table_name)).toEqual(
      expect.arrayContaining([
        'services',
        'incidents',
        'incident_services',
        'participants',
        'timeline_entries',
      ]),
    );
    const seqs = await prisma.$queryRaw<{ sequence_name: string }[]>`
      SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = 'public'`;
    expect(seqs.map((s) => s.sequence_name)).toContain('incident_number_seq');
  });

  it('TC-1.5-02 incidents inserted without seq get 1 then 2', async () => {
    const u = await createUser();
    const a = await insertIncident(u.id, 'A');
    const b = await insertIncident(u.id, 'B');
    expect([a.seq, b.seq]).toEqual([1, 2]);
  });

  it('TC-1.5-03 a rolled-back insert leaves a gap: numbers are never reused', async () => {
    const u = await createUser();
    const first = await insertIncident(u.id, 'A');
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.incident.create({
          data: { title: 'B', summary: 's', severity: 'SEV3', declaredById: u.id },
        });
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    const next = await insertIncident(u.id, 'C');
    expect(next.seq).toBeGreaterThan(first.seq + 1);
  });

  it('TC-1.5-04 service names are unique ignoring case', async () => {
    await prisma.service.create({ data: { name: 'Checkout', owningTeam: 'Pay' } });
    await expect(
      prisma.service.create({ data: { name: 'checkout', owningTeam: 'Pay' } }),
    ).rejects.toMatchObject({
      code: 'P2002',
    });
  });

  it('TC-1.5-05 a second COMMANDER on one incident is refused by the partial unique index', async () => {
    const [u1, u2] = [await createUser(), await createUser()];
    const inc = await insertIncident(u1.id);
    await prisma.participant.create({
      data: { incidentId: inc.id, userId: u1.id, role: 'COMMANDER', addedById: u1.id },
    });
    await expect(
      prisma.participant.create({
        data: { incidentId: inc.id, userId: u2.id, role: 'COMMANDER', addedById: u2.id },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    // A different role for the second user is fine.
    await prisma.participant.create({
      data: { incidentId: inc.id, userId: u2.id, role: 'RESPONDER', addedById: u2.id },
    });
  });

  it('TC-1.5-06 the same user twice on one incident is refused', async () => {
    const u = await createUser();
    const inc = await insertIncident(u.id);
    await prisma.participant.create({
      data: { incidentId: inc.id, userId: u.id, role: 'COMMANDER', addedById: u.id },
    });
    await expect(
      prisma.participant.create({
        data: { incidentId: inc.id, userId: u.id, role: 'RESPONDER', addedById: u.id },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('TC-1.5-07 a service linked to an incident cannot be deleted', async () => {
    const u = await createUser();
    const inc = await insertIncident(u.id);
    const svc = await prisma.service.create({ data: { name: 'Search', owningTeam: 'Core' } });
    await prisma.incidentService.create({ data: { incidentId: inc.id, serviceId: svc.id } });
    await expect(prisma.service.delete({ where: { id: svc.id } })).rejects.toMatchObject({ code: 'P2003' });
  });
});
