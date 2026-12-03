import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import type { Fixtures } from '../../../../test/helpers/users';
import { createFixtures } from '../../../../test/helpers/users';

const t = createTestApp();
const { app, prisma, services } = t;

let f: Fixtures;

beforeEach(async () => {
  await truncateAll();
  f = await createFixtures();
});
afterAll(disconnect);

describe('userService.getSummariesByIds (plan P6)', () => {
  it('TC-2.1-01 returns active and deactivated users, and leaves unknown IDs out', async () => {
    const unknown = randomUUID();
    const map = await services.userService.getSummariesByIds([f.member.id, f.inactive.id, unknown]);
    expect(map.size).toBe(2);
    expect(map.get(f.member.id)).toEqual({ id: f.member.id, name: f.member.name, email: f.member.email });
    expect(map.get(f.inactive.id)).toEqual({
      id: f.inactive.id,
      name: f.inactive.name,
      email: f.inactive.email,
    });
    expect(map.has(unknown)).toBe(false);
  });

  it('TC-2.1-02 empty input gives an empty map and makes no query', async () => {
    const spy = vi.spyOn(prisma.user, 'findMany');
    const map = await services.userService.getSummariesByIds([]);
    expect(map.size).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });

  it('uses one query for many IDs, even with repeats', async () => {
    const spy = vi.spyOn(prisma.user, 'findMany');
    const map = await services.userService.getSummariesByIds([f.member.id, f.member.id, f.admin.id]);
    expect(map.size).toBe(2);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('TC-2.1-03 GET /users as a Member still lists active users only', async () => {
    const member = await loginAs(app, f.member);
    const res = await member.get(`${API}/users`);
    expect(res.status).toBe(200);
    const ids = (res.body.items as { id: string }[]).map((u) => u.id);
    expect(ids).toContain(f.admin.id);
    expect(ids).not.toContain(f.inactive.id);
  });
});
