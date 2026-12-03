import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { disconnect, testPrisma, truncate } from '../../../../test/helpers/db';
import { createUser } from '../../../../test/helpers/users';
import { usersRepository as repo } from '../users.repository';

const prisma = testPrisma();

beforeEach(async () => {
  await truncate(['users']);
});
afterAll(disconnect);

describe('usersRepository', () => {
  it('TC-1.6-01 countActiveAdmins counts only active Admins', async () => {
    await createUser({ role: 'ADMIN' });
    await createUser({ role: 'ADMIN' });
    await createUser({ role: 'ADMIN', isActive: false });
    await createUser({ role: 'MEMBER' });
    expect(await repo.countActiveAdmins(prisma)).toBe(2);
  });

  it('TC-1.6-02 member search is case-insensitive over name and email', async () => {
    await createUser({ name: 'Alice', email: 'a@x.test' });
    await createUser({ name: 'Zed', email: 'x@alibaba.test' });
    await createUser({ name: 'Bob', email: 'b@x.test' });

    const { items, total } = await repo.searchSummaries(prisma, { q: 'ALI', page: 1, pageSize: 20 });
    expect(items.map((u) => u.name).sort()).toEqual(['Alice', 'Zed']);
    expect(total).toBe(2);
  });

  it('TC-1.6-03 member search never returns inactive users', async () => {
    await createUser({ name: 'Alice Active' });
    await createUser({ name: 'Alice Gone', isActive: false });
    const { items } = await repo.searchSummaries(prisma, { q: 'alice', page: 1, pageSize: 20 });
    expect(items.map((u) => u.name)).toEqual(['Alice Active']);
  });

  it('TC-1.6-04 member projection has exactly id, name and email', async () => {
    await createUser({ name: 'Alice' });
    const { items } = await repo.searchSummaries(prisma, { page: 1, pageSize: 20 });
    expect(Object.keys(items[0]!).sort()).toEqual(['email', 'id', 'name']);
  });

  it('admin search returns UserDetail without the password hash, with filters and paging', async () => {
    await createUser({ name: 'A', role: 'ADMIN' });
    await createUser({ name: 'B', role: 'MEMBER', isActive: false });
    await createUser({ name: 'C', role: 'MEMBER' });

    const all = await repo.searchDetails(prisma, { page: 1, pageSize: 2 });
    expect(all.total).toBe(3);
    expect(all.items.map((u) => u.name)).toEqual(['A', 'B']);
    expect(Object.keys(all.items[0]!)).not.toContain('passwordHash');
    expect(typeof all.items[0]!.createdAt).toBe('string');

    const inactive = await repo.searchDetails(prisma, { isActive: false, page: 1, pageSize: 20 });
    expect(inactive.items.map((u) => u.name)).toEqual(['B']);
    const admins = await repo.searchDetails(prisma, { appRole: 'ADMIN', page: 1, pageSize: 20 });
    expect(admins.items.map((u) => u.name)).toEqual(['A']);
  });

  it('findById, findByEmail, create and update round-trip', async () => {
    const created = await repo.create(prisma, {
      email: 'new@x.test',
      name: 'New',
      passwordHash: 'h',
      appRole: 'MEMBER',
      mustChangePassword: true,
    });
    expect((await repo.findById(prisma, created.id))?.email).toBe('new@x.test');
    expect((await repo.findByEmail(prisma, 'new@x.test'))?.id).toBe(created.id);
    expect(await repo.findByEmail(prisma, 'nobody@x.test')).toBeNull();

    const updated = await repo.update(prisma, created.id, { name: 'Renamed' });
    expect(updated.name).toBe('Renamed');
  });
});
