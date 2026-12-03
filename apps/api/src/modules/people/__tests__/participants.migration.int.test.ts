import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { disconnect, testPrisma, truncateAll } from '../../../../test/helpers/db';
import { testDatabaseUrl } from '../../../../test/helpers/env';
import { insertIncident } from '../../../../test/helpers/incidents';
import { createUser } from '../../../../test/helpers/users';
import { createParticipantService } from '../index';

const prisma = testPrisma();
const { services } = createTestApp();
const participants = createParticipantService({ prisma, userService: services.userService });

beforeEach(truncateAll);
afterAll(disconnect);

const API_DIR = fileURLToPath(new URL('../../../..', import.meta.url));
const MIGRATION = fileURLToPath(
  new URL('../../../../prisma/migrations/20261203140000_people_full/migration.sql', import.meta.url),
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

describe('people_full migration and the full Participant model', () => {
  it('TC-1.1-01 the migration backfills rows created before it and makes the columns NOT NULL', async () => {
    const [u1, u2] = [await createUser(), await createUser()];
    const inc = await insertIncident({ declaredById: u1.id });
    const created1 = new Date('2026-12-01T10:00:00.000Z');
    const created2 = new Date('2026-12-01T11:00:00.000Z');
    await prisma.participant.create({
      data: { incidentId: inc.id, userId: u1.id, role: 'COMMANDER', addedById: u1.id, createdAt: created1 },
    });
    await prisma.participant.create({
      data: { incidentId: inc.id, userId: u2.id, role: 'RESPONDER', addedById: u2.id, createdAt: created2 },
    });

    type Row = {
      user_id: string;
      added_by_id: string;
      role_since: Date;
      updated_at: Date;
      created_at: Date;
    };
    let rows: Row[] = [];
    let nullable: { column_name: string; is_nullable: string }[] = [];
    // DDL is transactional in Postgres: go back to the phase E shape, replay the migration, look, roll back.
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('DROP INDEX participants_one_comms_lead');
        await tx.$executeRawUnsafe(
          'ALTER TABLE participants DROP COLUMN added_by_id, DROP COLUMN role_since, DROP COLUMN updated_at',
        );
        for (const statement of migrationStatements()) await tx.$executeRawUnsafe(statement);
        rows = await tx.$queryRawUnsafe<Row[]>('SELECT * FROM participants ORDER BY created_at');
        nullable = await tx.$queryRawUnsafe(
          `SELECT column_name, is_nullable FROM information_schema.columns
           WHERE table_name = 'participants' AND column_name IN ('added_by_id', 'role_since', 'updated_at')`,
        );
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);

    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r.added_by_id).toBe(r.user_id);
      expect(r.role_since.getTime()).toBe(r.created_at.getTime());
      expect(r.updated_at.getTime()).toBe(r.created_at.getTime());
    }
    expect(nullable).toHaveLength(3);
    expect(nullable.every((c) => c.is_nullable === 'NO')).toBe(true);
  });

  it('TC-1.1-02 a second COMMS_LEAD for the same incident fails', async () => {
    const [a, b, c] = [await createUser(), await createUser(), await createUser()];
    const inc = await insertIncident({ commanderId: a.id });
    await prisma.participant.create({
      data: { incidentId: inc.id, userId: b.id, role: 'COMMS_LEAD', addedById: a.id },
    });
    await expect(
      prisma.participant.create({
        data: { incidentId: inc.id, userId: c.id, role: 'COMMS_LEAD', addedById: a.id },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('TC-1.1-03 both partial unique indexes exist after all migrations', async () => {
    const rows = await prisma.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE tablename = 'participants'`;
    const names = rows.map((r) => r.indexname);
    expect(names).toContain('participants_one_commander');
    expect(names).toContain('participants_one_comms_lead');
  });

  it('TC-1.1-04 prisma migrate diff against schema.prisma does not drop the partial indexes', () => {
    const require = createRequire(import.meta.url);
    const prismaCli = require.resolve('prisma/build/index.js');
    const out = execFileSync(
      process.execPath,
      [
        prismaCli,
        'migrate',
        'diff',
        '--from-url',
        testDatabaseUrl(),
        '--to-schema-datamodel',
        'prisma/schema.prisma',
        '--script',
      ],
      { cwd: API_DIR, env: { ...process.env, DATABASE_URL: testDatabaseUrl() } },
    ).toString();
    expect(out).not.toMatch(/DROP INDEX\s+"?participants_one_/i);
  });

  it('TC-1.1-05 addInitialCommander sets addedById to the declarer and a roleSince', async () => {
    const u = await createUser();
    const inc = await insertIncident({ declaredById: u.id });
    await prisma.$transaction((tx) => participants.addInitialCommander(tx, inc.id, u.id));
    const row = await prisma.participant.findFirstOrThrow({ where: { incidentId: inc.id } });
    expect(row.addedById).toBe(u.id);
    expect(row.roleSince).toBeInstanceOf(Date);
    expect(row.updatedAt).toBeInstanceOf(Date);
  });
});
