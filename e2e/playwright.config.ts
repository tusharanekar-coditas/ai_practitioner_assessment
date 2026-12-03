import { defineConfig, devices } from '@playwright/test';
import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';

// Seeded account credentials (SEED_ADMIN_EMAIL, ...) come from the repo-root .env.
loadDotenv({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

/**
 * End-to-end tests (CONTEXT.md section 7). They run against a running stack:
 * `docker compose up` (+ `npm run db:seed`) or `npm run dev`. Set E2E_BASE_URL to point elsewhere.
 * Set E2E_START_WEB=1 to let Playwright start only the web dev server (enough for the smoke test).
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.E2E_START_WEB
    ? {
        command: 'npm run dev -w apps/web',
        cwd: '..',
        url: baseURL,
        reuseExistingServer: true,
        timeout: 60_000,
      }
    : undefined,
});
