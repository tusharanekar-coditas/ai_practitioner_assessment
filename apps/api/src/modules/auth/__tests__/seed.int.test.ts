import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { seed, SeedConfigError } from '../../../../prisma/seed';
import { disconnect, testPrisma, truncate } from '../../../../test/helpers/db';
import { testDatabaseUrl } from '../../../../test/helpers/env';
import { verifyPassword } from '../password';

const prisma = testPrisma();

const env = {
  SEED_ADMIN_EMAIL: 'first.admin@x.test',
  SEED_ADMIN_PASSWORD: 'admin-seed-password',
  SEED_DEMO_PASSWORD: 'demo-seed-password',
};

beforeEach(async () => {
  await truncate(['users']);
});
afterAll(disconnect);

describe('seed (AUTH-5, AU-R18, UC-11)', () => {
  it('TC-1.12-01 creates one Admin who can log in plus the five demo Members', async () => {
    await seed(prisma, env);

    const admins = await prisma.user.findMany({ where: { appRole: 'ADMIN' } });
    expect(admins).toHaveLength(1);
    expect(admins[0]).toMatchObject({
      email: 'first.admin@x.test',
      mustChangePassword: false,
      isActive: true,
    });
    expect(await verifyPassword(env.SEED_ADMIN_PASSWORD, admins[0]!.passwordHash)).toBe(true);

    const members = await prisma.user.findMany({ where: { appRole: 'MEMBER' }, orderBy: { email: 'asc' } });
    expect(members.map((m) => m.email)).toEqual([
      'alice@example.test',
      'bob@example.test',
      'carol@example.test',
      'dave@example.test',
      'erin@example.test',
    ]);
    for (const m of members) {
      expect(m.mustChangePassword).toBe(false);
      expect(await verifyPassword(env.SEED_DEMO_PASSWORD, m.passwordHash)).toBe(true);
    }
  });

  it('TC-1.12-02 running twice leaves one Admin and five Members', async () => {
    await seed(prisma, env);
    await seed(prisma, env);
    expect(await prisma.user.count({ where: { appRole: 'ADMIN' } })).toBe(1);
    expect(await prisma.user.count({ where: { appRole: 'MEMBER' } })).toBe(5);
  });

  it('TC-1.12-03 a second run with a different admin password leaves the existing Admin unchanged', async () => {
    await seed(prisma, env);
    await seed(prisma, { ...env, SEED_ADMIN_PASSWORD: 'a-different-password' });
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'first.admin@x.test' } });
    expect(await verifyPassword(env.SEED_ADMIN_PASSWORD, admin.passwordHash)).toBe(true);
    expect(await verifyPassword('a-different-password', admin.passwordHash)).toBe(false);
  });

  it('TC-1.12-04 without SEED_ADMIN_EMAIL it throws a clear error and creates no users', async () => {
    const { SEED_ADMIN_EMAIL: _omit, ...incomplete } = env;
    await expect(seed(prisma, incomplete)).rejects.toThrow(SeedConfigError);
    await expect(seed(prisma, incomplete)).rejects.toThrow(/SEED_ADMIN_EMAIL/);
    expect(await prisma.user.count()).toBe(0);
  });

  it('TC-1.12-04 the script itself exits non-zero and names the missing variable', () => {
    const require = createRequire(import.meta.url);
    const tsxCli = require.resolve('tsx/cli');
    const apiDir = fileURLToPath(new URL('../../../..', import.meta.url));
    const { SEED_ADMIN_EMAIL: _omit, ...incomplete } = env;

    let status: number | null = 0;
    let stderr = '';
    try {
      execFileSync(process.execPath, [tsxCli, 'prisma/seed.ts'], {
        cwd: apiDir,
        env: { ...process.env, ...incomplete, SEED_ADMIN_EMAIL: '', DATABASE_URL: testDatabaseUrl() },
        stdio: 'pipe',
      });
    } catch (err) {
      const e = err as { status: number | null; stderr: Buffer };
      status = e.status;
      stderr = e.stderr.toString();
    }
    expect(status).not.toBe(0);
    expect(stderr).toContain('SEED_ADMIN_EMAIL');
  });
});
