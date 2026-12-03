// Seed script (AUTH-5, AU-R18, UC-11). Run with `npm run db:seed`.
// Creates the first Admin from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD and two demo Members, then the sample service
// catalog, incidents (prisma/seed/incidents.ts), participants and actions (prisma/seed/actions.ts). Safe to re-run: existing users, services and incidents are never
// changed or duplicated. Later modules extend this file with their own sample data.
import { emailSchema, passwordSchema } from '@im/shared';
import { PrismaClient } from '@prisma/client';
import { config as loadDotenv } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { hashPassword } from '../src/modules/auth/password';
import { seedActions } from './seed/actions';
import { seedIncidents } from './seed/incidents';
import { seedPeople } from './seed/people';

const seedEnvSchema = z.object({
  SEED_ADMIN_EMAIL: emailSchema,
  SEED_ADMIN_PASSWORD: passwordSchema,
  SEED_DEMO_PASSWORD: passwordSchema,
});

export type SeedEnv = z.infer<typeof seedEnvSchema>;

/** Raised when a seed variable is missing or invalid. The message names every bad variable. */
export class SeedConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SeedConfigError';
  }
}

export function parseSeedEnv(env: Record<string, string | undefined>): SeedEnv {
  const parsed = seedEnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new SeedConfigError(
      `Cannot seed: missing or invalid environment variables. ${problems.join('; ')}. See .env.example.`,
    );
  }
  return parsed.data;
}

export const DEMO_MEMBERS = [
  { email: 'alice@example.test', name: 'Alice Demo' },
  { email: 'bob@example.test', name: 'Bob Demo' },
  // Carol, Dave and Erin fill the other incident roles of the sample incidents (prisma/seed/people.ts).
  { email: 'carol@example.test', name: 'Carol Demo' },
  { email: 'dave@example.test', name: 'Dave Demo' },
  { email: 'erin@example.test', name: 'Erin Demo' },
] as const;

/** Creates the first Admin, the demo Members, the sample catalog, incidents and participants if they don't exist yet. Existing rows are left alone. */
export async function seed(
  prisma: PrismaClient,
  env: Record<string, string | undefined> = process.env,
): Promise<void> {
  const config = parseSeedEnv(env);

  const adminHash = await hashPassword(config.SEED_ADMIN_PASSWORD);
  await prisma.user.upsert({
    where: { email: config.SEED_ADMIN_EMAIL },
    update: {}, // AU-R18: running again changes nothing
    create: {
      email: config.SEED_ADMIN_EMAIL,
      name: 'Admin',
      passwordHash: adminHash,
      appRole: 'ADMIN',
      mustChangePassword: false,
    },
  });

  const demoHash = await hashPassword(config.SEED_DEMO_PASSWORD);
  for (const member of DEMO_MEMBERS) {
    await prisma.user.upsert({
      where: { email: member.email },
      update: {},
      create: {
        email: member.email,
        name: member.name,
        passwordHash: demoHash,
        appRole: 'MEMBER',
        mustChangePassword: false,
      },
    });
  }

  await seedIncidents(prisma, { adminEmail: config.SEED_ADMIN_EMAIL });
  await seedPeople(prisma);
  await seedActions(prisma);
}

async function main(): Promise<void> {
  loadDotenv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });
  try {
    parseSeedEnv(process.env); // fail fast, before touching the database
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    await seed(prisma);
    console.warn('Seed complete.');
  } catch (err) {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

// Run only when executed directly (`tsx prisma/seed.ts`), not when imported by tests.
const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) void main();
