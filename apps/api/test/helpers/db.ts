import type { PrismaClient } from '@prisma/client';
import { createPrismaClient } from '../../src/common/db';
import { testDatabaseUrl } from './env';

let client: PrismaClient | undefined;

/** One Prisma client per test worker, pointed at the test database. */
export function testPrisma(): PrismaClient {
  client ??= createPrismaClient(testDatabaseUrl());
  return client;
}

/** Every domain table (DB names). `truncateAll` empties them all; `CASCADE` also covers anything that references them. */
export const ALL_TABLES = [
  'users',
  'services',
  'incidents',
  'incident_services',
  'participants',
  'timeline_entries',
  'action_items',
  'sessions',
  'login_throttles',
];

/** Truncates the given tables (DB names, e.g. `users`) and everything that references them. */
export async function truncate(tables: string[]): Promise<void> {
  if (tables.length === 0) return;
  for (const t of tables) {
    if (!/^[a-z_]+$/.test(t)) throw new Error(`Invalid table name: ${t}`);
  }
  const list = tables.map((t) => `"${t}"`).join(', ');
  await testPrisma().$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
  // The incident number sequence is owned by incidents.seq, so RESTART IDENTITY resets it when incidents go.
  // Restart it explicitly too: tests expect the first incident of a test to be INC-0001.
  if (tables.some((t) => t === 'users' || t === 'incidents')) {
    await testPrisma().$executeRawUnsafe('ALTER SEQUENCE incident_number_seq RESTART WITH 1');
  }
}

/** Empties every domain table and restarts the incident numbers. */
export function truncateAll(): Promise<void> {
  return truncate(ALL_TABLES);
}

export async function disconnect(): Promise<void> {
  await client?.$disconnect();
  client = undefined;
}
