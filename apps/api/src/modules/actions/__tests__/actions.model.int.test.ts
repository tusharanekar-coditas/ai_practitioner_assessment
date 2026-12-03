import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { disconnect, testPrisma, truncateAll } from '../../../../test/helpers/db';
import { addParticipant, insertIncident } from '../../../../test/helpers/incidents';
import { createUser } from '../../../../test/helpers/users';

const prisma = testPrisma();

beforeEach(truncateAll);
afterAll(disconnect);

const MIGRATION = fileURLToPath(
  new URL('../../../../prisma/migrations/20261203150000_actions/migration.sql', import.meta.url),
);

class Rollback extends Error {}

/** The statements of the migration file, comments stripped (Prisma raw queries run one statement at a time). */
function migrationStatements(): string[] {
  const sql = readFileSync(MIGRATION, 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n');
  return sql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function world() {
  const owner = await createUser();
  const incident = await insertIncident({ commanderId: owner.id });
  return { owner, incident };
}

describe('action_items data model and migration', () => {
  it('TC-1.3-01 the table exists, the enum is declared in display order, and the migration replays on a DB with data', async () => {
    const { incident } = await world();
    await addParticipant(incident.id, (await createUser()).id, 'RESPONDER');
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`;
    expect(tables.map((t) => t.table_name)).toContain('action_items');
    const labels = await prisma.$queryRaw<{ enumlabel: string }[]>`
      SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'ActionStatus' ORDER BY e.enumsortorder`;
    expect(labels.map((l) => l.enumlabel)).toEqual(['OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED']);

    // DDL is transactional in Postgres: drop the table, replay the migration over existing incidents, roll back.
    let existsAgain = false;
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('DROP TABLE action_items');
        await tx.$executeRawUnsafe('DROP TYPE "ActionStatus"');
        await tx.$executeRawUnsafe('DROP TYPE "ActionType"');
        for (const statement of migrationStatements()) await tx.$executeRawUnsafe(statement);
        const rows = await tx.$queryRawUnsafe<{ n: bigint }[]>(
          `SELECT count(*) AS n FROM information_schema.tables WHERE table_name = 'action_items'`,
        );
        existsAgain = Number(rows[0]?.n) === 1;
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
    expect(existsAgain).toBe(true);
  });

  it('TC-1.3-02 an insert with only required fields gets the defaults', async () => {
    const { owner, incident } = await world();
    const row = await prisma.actionItem.create({
      data: {
        incidentId: incident.id,
        type: 'MITIGATION',
        title: 'Roll back',
        ownerId: owner.id,
        createdById: owner.id,
      },
    });
    expect(row.status).toBe('OPEN');
    expect(row.endedAt).toBeNull();
    expect(row.dueDate).toBeNull();
    expect(row.createdAt).toBeInstanceOf(Date);
    expect(row.updatedAt).toBeInstanceOf(Date);
  });

  it('TC-1.3-03 a blank title fails on action_items_title_not_blank', async () => {
    const { owner, incident } = await world();
    await expect(
      prisma.actionItem.create({
        data: {
          incidentId: incident.id,
          type: 'MITIGATION',
          title: '   ',
          ownerId: owner.id,
          createdById: owner.id,
        },
      }),
    ).rejects.toThrow(/action_items_title_not_blank/);
  });

  it('TC-1.3-04 ended_at must match the status', async () => {
    const { owner, incident } = await world();
    const base = {
      incidentId: incident.id,
      type: 'MITIGATION' as const,
      title: 'x',
      ownerId: owner.id,
      createdById: owner.id,
    };
    await expect(
      prisma.actionItem.create({ data: { ...base, status: 'DONE', endedAt: null } }),
    ).rejects.toThrow(/action_items_ended_at_matches_status/);
    await expect(
      prisma.actionItem.create({ data: { ...base, status: 'OPEN', endedAt: new Date() } }),
    ).rejects.toThrow(/action_items_ended_at_matches_status/);
    await prisma.actionItem.create({ data: { ...base, status: 'CANCELLED', endedAt: new Date() } });
  });

  it('TC-1.3-05 a MITIGATION with a postmortem_id fails on action_items_follow_up_type', async () => {
    const { owner, incident } = await world();
    await expect(
      prisma.actionItem.create({
        data: {
          incidentId: incident.id,
          type: 'MITIGATION',
          title: 'x',
          ownerId: owner.id,
          createdById: owner.id,
          postmortemId: randomUUID(),
        },
      }),
    ).rejects.toThrow(/action_items_follow_up_type/);
  });

  it('TC-1.3-06 a FOLLOW_UP with a random postmortem_id succeeds (no foreign key yet)', async () => {
    const { owner, incident } = await world();
    const row = await prisma.actionItem.create({
      data: {
        incidentId: incident.id,
        type: 'FOLLOW_UP',
        title: 'x',
        ownerId: owner.id,
        createdById: owner.id,
        postmortemId: randomUUID(),
      },
    });
    expect(row.postmortemId).not.toBeNull();
  });

  it('TC-1.3-07 the three indexes exist', async () => {
    const rows = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE tablename = 'action_items'`;
    const defs = rows.map((r) => r.indexdef);
    expect(defs.some((d) => /\(incident_id\)/.test(d))).toBe(true);
    expect(defs.some((d) => /\(owner_id, status\)/.test(d))).toBe(true);
    expect(defs.some((d) => /\(postmortem_id\)/.test(d))).toBe(true);
  });

  it('TC-1.3-08 due_date is a Postgres date', async () => {
    const rows = await prisma.$queryRaw<{ data_type: string }[]>`
      SELECT data_type FROM information_schema.columns
      WHERE table_name = 'action_items' AND column_name = 'due_date'`;
    expect(rows[0]?.data_type).toBe('date');
  });
});
