import type { PrismaClient } from '@prisma/client';
import { createPrismaClient } from '../../src/common/db';
import { testDatabaseUrl } from './env';

let client: PrismaClient | undefined;

/** One Prisma client per test worker, pointed at the test database. */
export function testPrisma(): PrismaClient {
  client ??= createPrismaClient(testDatabaseUrl());
  return client;
}

/** Truncates the given tables (DB names, e.g. `users`) and everything that references them. */
export async function truncate(tables: string[]): Promise<void> {
  if (tables.length === 0) return;
  for (const t of tables) {
    if (!/^[a-z_]+$/.test(t)) throw new Error(`Invalid table name: ${t}`);
  }
  const list = tables.map((t) => `"${t}"`).join(', ');
  await testPrisma().$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

export async function disconnect(): Promise<void> {
  await client?.$disconnect();
  client = undefined;
}
