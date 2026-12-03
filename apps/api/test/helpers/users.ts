import type { AppRole } from '@im/shared';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../../src/modules/auth/password';
import { testPrisma } from './db';

export const DEFAULT_PASSWORD = 'Password123!';

export interface TestUser {
  id: string;
  email: string;
  name: string;
  /** Plain-text password (the DB only has the hash). */
  password: string;
  appRole: AppRole;
  isActive: boolean;
  mustChangePassword: boolean;
}

export interface CreateUserOptions {
  role?: AppRole;
  password?: string;
  mustChangePassword?: boolean;
  isActive?: boolean;
  email?: string;
  name?: string;
}

// Hashing is the slow part of fixtures; the hash embeds its salt, so reusing one per password is safe in tests.
const hashes = new Map<string, Promise<string>>();
function cachedHash(password: string): Promise<string> {
  let hash = hashes.get(password);
  if (!hash) {
    hash = hashPassword(password);
    hashes.set(password, hash);
  }
  return hash;
}

/** Inserts a user straight into the test database. */
export async function createUser(options: CreateUserOptions = {}): Promise<TestUser> {
  const password = options.password ?? DEFAULT_PASSWORD;
  const id = randomUUID();
  const role = options.role ?? 'MEMBER';
  const isActive = options.isActive ?? true;
  const email = (options.email ?? `user-${id.slice(0, 8)}@x.test`).trim().toLowerCase();
  const name = options.name ?? `User ${id.slice(0, 8)}`;
  const mustChangePassword = options.mustChangePassword ?? false;
  await testPrisma().user.create({
    data: {
      id,
      email,
      name,
      passwordHash: await cachedHash(password),
      appRole: role,
      isActive,
      mustChangePassword,
      deactivatedAt: isActive ? null : new Date(),
    },
  });
  return { id, email, name, password, appRole: role, isActive, mustChangePassword };
}

export interface Fixtures {
  admin: TestUser;
  admin2: TestUser;
  member: TestUser;
  inactive: TestUser;
}

/** Default fixtures from testcases.md: two active Admins, an active Member, a deactivated Member. */
export async function createFixtures(): Promise<Fixtures> {
  const admin = await createUser({ role: 'ADMIN', email: 'admin@x.test', name: 'Admin One' });
  const admin2 = await createUser({ role: 'ADMIN', email: 'admin2@x.test', name: 'Admin Two' });
  const member = await createUser({ role: 'MEMBER', email: 'member@x.test', name: 'Member One' });
  const inactive = await createUser({
    role: 'MEMBER',
    email: 'inactive@x.test',
    name: 'Inactive Person',
    isActive: false,
  });
  return { admin, admin2, member, inactive };
}
