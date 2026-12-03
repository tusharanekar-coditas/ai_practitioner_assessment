import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';

let loaded = false;

/** Loads the repo-root .env once (if present). Real environment variables win over the file. */
export function loadRootEnv(): void {
  if (loaded) return;
  loaded = true;
  loadDotenv({ path: fileURLToPath(new URL('../../../../.env', import.meta.url)) });
}

export const DEFAULT_TEST_DATABASE_URL = 'postgresql://incident:incident@localhost:5432/incident_test';

/** URL of the integration-test database. Refuses anything not named `*_test` so dev data is never wiped. */
export function testDatabaseUrl(): string {
  loadRootEnv();
  const url = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;
  const dbName = new URL(url).pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to use "${dbName}" as the test database. Its name must end with "_test".`);
  }
  return url;
}
