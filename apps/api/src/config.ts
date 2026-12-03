import { z } from 'zod';

/** Environment variables of CONTEXT.md section 8 that the API needs. Seed variables are checked by the seed script. */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().min(1).optional(),
  SESSION_SECRET: z.string().min(32, 'must be at least 32 characters'),
  WEB_ORIGIN: z.string().url(),
});

export interface Config {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  testDatabaseUrl?: string;
  sessionSecret: string;
  webOrigin: string;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/** Reads and validates the environment. Throws `ConfigError` naming every missing or invalid variable. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.') || '(env)'}: ${i.message}`);
    throw new ConfigError(`Invalid configuration. ${problems.join('; ')}`);
  }
  const e = parsed.data;
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    testDatabaseUrl: e.TEST_DATABASE_URL,
    sessionSecret: e.SESSION_SECRET,
    // Compare origins without a trailing slash so `http://x:5173/` and `http://x:5173` match.
    webOrigin: e.WEB_ORIGIN.replace(/\/+$/, ''),
  };
}
