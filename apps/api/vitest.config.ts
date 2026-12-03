import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const alias = {
  '@im/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
};

/**
 * Two projects (CONTEXT.md section 7):
 * - `unit`: pure tests, no database (`*.test.ts`).
 * - `integration`: Supertest / store / repository tests against the `incident_test` database
 *   (`*.api.test.ts`, `*.int.test.ts`). The global setup resets that database once per run.
 * Integration files run one at a time because they share the database.
 */
export default defineConfig({
  resolve: { alias },
  test: {
    environment: 'node',
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      include: ['src/modules/**'],
      exclude: ['src/modules/**/__tests__/**'],
      reporter: ['text-summary', 'text'],
      // NFR-5: at least 80% line coverage on backend module code.
      thresholds: { lines: 80 },
    },
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'unit',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          exclude: ['src/**/*.api.test.ts', 'src/**/*.int.test.ts'],
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'integration',
          environment: 'node',
          include: ['src/**/*.api.test.ts', 'src/**/*.int.test.ts'],
          globalSetup: ['./test/global-setup.ts'],
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
