import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { testDatabaseUrl } from './helpers/env';

/**
 * Runs once before the integration project: `prisma migrate reset --force --skip-seed` on the test database
 * (plan section 3.6). Fails with a clear message when Postgres is not reachable.
 */
export default function setup(): void {
  const url = testDatabaseUrl();
  process.env.TEST_DATABASE_URL = url;
  const require = createRequire(import.meta.url);
  const prismaCli = require.resolve('prisma/build/index.js');
  const apiDir = fileURLToPath(new URL('..', import.meta.url));
  try {
    execFileSync(
      process.execPath,
      [prismaCli, 'migrate', 'reset', '--force', '--skip-seed', '--skip-generate'],
      {
        cwd: apiDir,
        env: { ...process.env, DATABASE_URL: url },
        stdio: 'pipe',
      },
    );
  } catch (err) {
    const out = err as { stdout?: Buffer; stderr?: Buffer };
    throw new Error(
      `Could not reset the test database (${url.replace(/:[^:@/]*@/, ':***@')}). Is Postgres running ` +
        `(docker compose up db)?\n${out.stdout?.toString() ?? ''}${out.stderr?.toString() ?? ''}`,
    );
  }
}
