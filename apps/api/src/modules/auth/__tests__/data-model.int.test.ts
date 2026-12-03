import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { disconnect, testPrisma, truncate } from '../../../../test/helpers/db';

const prisma = testPrisma();

beforeEach(async () => {
  await truncate(['users']);
});
afterAll(disconnect);

describe('auth data model', () => {
  it('TC-1.1-01 migrations create the users, sessions and login_throttles tables', async () => {
    const rows = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`;
    const names = rows.map((r) => r.table_name);
    expect(names).toEqual(expect.arrayContaining(['users', 'sessions', 'login_throttles']));
  });

  it('TC-1.1-02 a second user with the same email violates the unique constraint', async () => {
    const data = { email: 'dup@x.test', name: 'A', passwordHash: 'h' };
    await prisma.user.create({ data });
    await expect(prisma.user.create({ data: { ...data, name: 'B' } })).rejects.toMatchObject({
      code: 'P2002',
    });
  });
});
