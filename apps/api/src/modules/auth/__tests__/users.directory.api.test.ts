import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncate } from '../../../../test/helpers/db';
import type { Fixtures } from '../../../../test/helpers/users';
import { createFixtures, createUser } from '../../../../test/helpers/users';

const t = createTestApp();
const { app, prisma } = t;
const { userService } = t.services;

let f: Fixtures;

beforeEach(async () => {
  await truncate(['users', 'login_throttles']);
  f = await createFixtures();
  t.clock.set(new Date());
});
afterAll(disconnect);

describe('access control on /users (AUTH-3, AU-R1, AU-R6)', () => {
  it('TC-1.8-11 GET /users, POST /users and PATCH /users/:id without a session are 401 UNAUTHENTICATED', async () => {
    for (const res of [
      await request(app).get(`${API}/users`),
      await request(app).post(`${API}/users`).send({}),
      await request(app).patch(`${API}/users/${f.member.id}`).send({}),
    ]) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('TC-1.8-13 a user who must change the password gets 403 PASSWORD_CHANGE_REQUIRED on GET /users', async () => {
    const forced = await createUser({ mustChangePassword: true });
    const agent = await loginAs(app, forced);
    const res = await agent.get(`${API}/users`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });

  it('TC-1.9-04 after changing the password the same user can list users', async () => {
    const forced = await createUser({ mustChangePassword: true });
    const agent = await loginAs(app, forced);
    await agent
      .post(`${API}/auth/change-password`)
      .send({ currentPassword: forced.password, newPassword: 'another-password-1' });
    const res = await agent.get(`${API}/users`);
    expect(res.status).toBe(200);
    const me = await agent.get(`${API}/auth/me`);
    expect(me.body.mustChangePassword).toBe(false);
  });
});

describe('GET /users as a Member (UC-10)', () => {
  it('TC-1.11-01 lists active users only, each with exactly id, name and email', async () => {
    const member = await loginAs(app, f.member);
    const res = await member.get(`${API}/users`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(3);
    for (const item of res.body.items) expect(Object.keys(item).sort()).toEqual(['email', 'id', 'name']);
    expect(res.body.items.map((i: { id: string }) => i.id)).not.toContain(f.inactive.id);
  });

  it('TC-1.11-02 ?q= matches name or email, case-insensitively', async () => {
    await createUser({ name: 'Alice Smith', email: 'a@x.test' });
    await createUser({ name: 'Zed', email: 'zed@alibaba.test' });
    const member = await loginAs(app, f.member);
    const res = await member.get(`${API}/users?q=ALI`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { name: string }) => i.name).sort()).toEqual(['Alice Smith', 'Zed']);
  });

  it('TC-1.11-03 isActive and appRole filters are ignored for a Member', async () => {
    const member = await loginAs(app, f.member);
    const res = await member.get(`${API}/users?isActive=false&appRole=ADMIN`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(3);
    for (const item of res.body.items) expect(Object.keys(item).sort()).toEqual(['email', 'id', 'name']);
  });

  it('TC-1.11-09 GET /users/:id gives UserSummary for an active user, 404 for an inactive or unknown one', async () => {
    const member = await loginAs(app, f.member);
    const active = await member.get(`${API}/users/${f.admin.id}`);
    expect(active.status).toBe(200);
    expect(Object.keys(active.body).sort()).toEqual(['email', 'id', 'name']);

    const inactive = await member.get(`${API}/users/${f.inactive.id}`);
    expect(inactive.status).toBe(404);
    expect(inactive.body.error.code).toBe('NOT_FOUND');

    const unknown = await member.get(`${API}/users/9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f`);
    expect(unknown.status).toBe(404);

    expect((await member.get(`${API}/users/not-a-uuid`)).status).toBe(400);
  });
});

describe('GET /users as an Admin (UC-10)', () => {
  it('TC-1.11-04 lists everyone including inactive users, as UserDetail without the password hash', async () => {
    const admin = await loginAs(app, f.admin);
    const res = await admin.get(`${API}/users`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(4);
    const inactive = res.body.items.find((i: { id: string }) => i.id === f.inactive.id);
    expect(inactive).toMatchObject({ isActive: false, appRole: 'MEMBER', mustChangePassword: false });
    expect(Object.keys(inactive).sort()).toEqual(
      [
        'appRole',
        'createdAt',
        'deactivatedAt',
        'email',
        'id',
        'isActive',
        'lastLoginAt',
        'mustChangePassword',
        'name',
      ].sort(),
    );
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('TC-1.11-05 filters by isActive and by appRole', async () => {
    const admin = await loginAs(app, f.admin);
    const inactive = await admin.get(`${API}/users?isActive=false`);
    expect(inactive.body.items.map((i: { id: string }) => i.id)).toEqual([f.inactive.id]);

    const admins = await admin.get(`${API}/users?appRole=ADMIN`);
    expect(admins.body.items.map((i: { id: string }) => i.id).sort()).toEqual(
      [f.admin.id, f.admin2.id].sort(),
    );
  });

  it('TC-1.11-10 GET /users/:id gives the UserDetail of an inactive user', async () => {
    const admin = await loginAs(app, f.admin);
    const res = await admin.get(`${API}/users/${f.inactive.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: f.inactive.id, isActive: false, appRole: 'MEMBER' });
    expect((await admin.get(`${API}/users/9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f`)).status).toBe(404);
  });
});

describe('pagination and order (CONTEXT.md section 6.4)', () => {
  it('TC-1.11-06 page 3 of 25 users with pageSize 10 has 5 items and the right totals', async () => {
    for (let i = 0; i < 21; i++) await createUser({ name: `Extra ${String(i).padStart(2, '0')}` });
    // 3 active fixtures + 21 extras + 1 inactive = 25 users in total; the Member view counts the 24 active ones.
    const admin = await loginAs(app, f.admin);
    const res = await admin.get(`${API}/users?page=3&pageSize=10`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 25, page: 3, pageSize: 10 });
    expect(res.body.items).toHaveLength(5);
  });

  it('defaults to page 1, pageSize 20', async () => {
    const member = await loginAs(app, f.member);
    const res = await member.get(`${API}/users`);
    expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: 3 });
  });

  it('TC-1.11-07 pageSize 101 is 400 VALIDATION_ERROR', async () => {
    const member = await loginAs(app, f.member);
    const res = await member.get(`${API}/users?pageSize=101`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-1.11-08 results are sorted by name, ascending', async () => {
    await createUser({ name: 'Aaron' });
    await createUser({ name: 'Zoe' });
    const member = await loginAs(app, f.member);
    const names = (await member.get(`${API}/users`)).body.items.map((i: { name: string }) => i.name);
    expect(names).toEqual([...names].sort());
    expect(names[0]).toBe('Aaron');
  });
});

describe('userService for other modules (spec section 9.1)', () => {
  it('TC-1.11-11 getActiveUserOrThrow returns an active user and throws for an inactive or unknown one', async () => {
    const user = await userService.getActiveUserOrThrow(f.member.id);
    expect(user).toMatchObject({ id: f.member.id, name: 'Member One', isActive: true });

    await expect(userService.getActiveUserOrThrow(f.inactive.id)).rejects.toMatchObject({
      status: 409,
      code: 'USER_INACTIVE',
    });
    await expect(
      userService.getActiveUserOrThrow('9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f'),
    ).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('getActiveUserOrThrow works inside a transaction', async () => {
    await prisma.$transaction(async (tx) => {
      const user = await userService.getActiveUserOrThrow(f.member.id, { tx });
      expect(user.id).toBe(f.member.id);
    });
  });

  it('TC-1.11-12 searchActive never returns inactive users', async () => {
    await createUser({ name: 'Anna Active' });
    await createUser({ name: 'Anna Gone', isActive: false });
    const result = await userService.searchActive('anna');
    expect(result.items.map((i) => i.name)).toEqual(['Anna Active']);
    expect(Object.keys(result.items[0]!).sort()).toEqual(['email', 'id', 'name']);

    const all = await userService.searchActive('a');
    expect(all.items.map((i) => i.id)).not.toContain(f.inactive.id);
    expect(result).toMatchObject({ page: 1, pageSize: 20, total: 1 });
  });

  it('lockActiveUser succeeds for an active user and bumps updated_at', async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: f.member.id } });
    t.clock.advance(60_000);
    await prisma.$transaction((tx) => userService.lockActiveUser(tx, f.member.id));
    const after = await prisma.user.findUniqueOrThrow({ where: { id: f.member.id } });
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  });

  it('lockActiveUser is 404 for an unknown user and 409 USER_INACTIVE for an inactive one', async () => {
    await expect(
      prisma.$transaction((tx) => userService.lockActiveUser(tx, '9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f')),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(
      prisma.$transaction((tx) => userService.lockActiveUser(tx, f.inactive.id)),
    ).rejects.toMatchObject({
      status: 409,
      code: 'USER_INACTIVE',
    });
  });
});
