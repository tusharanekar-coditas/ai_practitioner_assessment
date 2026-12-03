import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncate } from '../../../../test/helpers/db';
import type { Fixtures } from '../../../../test/helpers/users';
import { createFixtures } from '../../../../test/helpers/users';
import type { CommanderCheck } from '../ports/commander-check';

// Stand-in for the real incidents/people check (AU-R15): `commanding` maps a user ID to the incidents they command.
const commanding = new Map<string, { id: string; number: string }[]>();
const commanderCheck: CommanderCheck = {
  listOpenIncidentsCommandedBy: async (userId) => commanding.get(userId) ?? [],
};

const t = createTestApp({ commanderCheck });
const { app, prisma } = t;

let f: Fixtures;

beforeEach(async () => {
  await truncate(['users', 'login_throttles']);
  f = await createFixtures();
  commanding.clear();
  t.clock.set(new Date());
  t.logs.lines.length = 0;
});
afterAll(disconnect);

const login = (email: string, password: string) =>
  request(app).post(`${API}/auth/login`).send({ email, password });

const newUser = {
  email: ' New@X.test',
  name: 'New Person',
  appRole: 'MEMBER',
  temporaryPassword: 'temporary-pass-1',
};

describe('POST /users (UC-6)', () => {
  it('TC-1.10-01 an Admin creates a user: normalized email, active, must change password', async () => {
    const admin = await loginAs(app, f.admin);
    const res = await admin.post(`${API}/users`).send(newUser);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      email: 'new@x.test',
      name: 'New Person',
      appRole: 'MEMBER',
      isActive: true,
      mustChangePassword: true,
    });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('TC-1.10-02 the new user can log in with the temporary password and must change it', async () => {
    const admin = await loginAs(app, f.admin);
    await admin.post(`${API}/users`).send(newUser);
    const res = await login('new@x.test', newUser.temporaryPassword);
    expect(res.status).toBe(200);
    expect(res.body.mustChangePassword).toBe(true);
  });

  it('TC-1.10-03 the stored hash is not the temporary password', async () => {
    const admin = await loginAs(app, f.admin);
    await admin.post(`${API}/users`).send(newUser);
    const row = await prisma.user.findUniqueOrThrow({ where: { email: 'new@x.test' } });
    expect(row.passwordHash).not.toBe(newUser.temporaryPassword);
    expect(row.passwordHash.startsWith('$argon2id$')).toBe(true);
  });

  it('TC-1.10-04 an email that exists in another case, or belongs to an inactive user, is 409 EMAIL_TAKEN', async () => {
    const admin = await loginAs(app, f.admin);
    const sameEmailOtherCase = await admin.post(`${API}/users`).send({ ...newUser, email: 'MEMBER@x.test' });
    expect(sameEmailOtherCase.status).toBe(409);
    expect(sameEmailOtherCase.body.error.code).toBe('EMAIL_TAKEN');

    const inactiveEmail = await admin.post(`${API}/users`).send({ ...newUser, email: f.inactive.email });
    expect(inactiveEmail.status).toBe(409);
    expect(inactiveEmail.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('TC-1.10-05 a Member gets 403 FORBIDDEN', async () => {
    const member = await loginAs(app, f.member);
    const res = await member.post(`${API}/users`).send(newUser);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('TC-1.10-06 a 7-character temporary password is 400 VALIDATION_ERROR', async () => {
    const admin = await loginAs(app, f.admin);
    const res = await admin.post(`${API}/users`).send({ ...newUser, temporaryPassword: 'short77' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('an Admin can create another Admin', async () => {
    const admin = await loginAs(app, f.admin);
    const res = await admin.post(`${API}/users`).send({ ...newUser, appRole: 'ADMIN' });
    expect(res.status).toBe(201);
    expect(res.body.appRole).toBe('ADMIN');
  });

  it('without a session it is 401, before any validation', async () => {
    const res = await request(app).post(`${API}/users`).send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('PATCH /users/:id (UC-7)', () => {
  it('TC-1.10-07 an Admin changes the name', async () => {
    const admin = await loginAs(app, f.admin);
    const res = await admin.patch(`${API}/users/${f.member.id}`).send({ name: 'New Name' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('New Name');
  });

  it('TC-1.10-08 an Admin promotes a Member and demotes another Admin', async () => {
    const admin = await loginAs(app, f.admin);
    const promote = await admin.patch(`${API}/users/${f.member.id}`).send({ appRole: 'ADMIN' });
    expect(promote.status).toBe(200);
    expect(promote.body.appRole).toBe('ADMIN');
    const demote = await admin.patch(`${API}/users/${f.admin2.id}`).send({ appRole: 'MEMBER' });
    expect(demote.status).toBe(200);
    expect(demote.body.appRole).toBe('MEMBER');
  });

  it('TC-1.10-09 an Admin changing their own role is 409 SELF_ACTION_NOT_ALLOWED', async () => {
    const admin = await loginAs(app, f.admin);
    const res = await admin.patch(`${API}/users/${f.admin.id}`).send({ appRole: 'MEMBER' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SELF_ACTION_NOT_ALLOWED');
  });

  it('an Admin can rename themself (no role change)', async () => {
    const admin = await loginAs(app, f.admin);
    const res = await admin.patch(`${API}/users/${f.admin.id}`).send({ name: 'Renamed Admin' });
    expect(res.status).toBe(200);
  });

  it('TC-1.10-10 two Admins demoting each other at the same time: one wins, one gets 409 LAST_ADMIN', async () => {
    const a1 = await loginAs(app, f.admin);
    const a2 = await loginAs(app, f.admin2);
    const [r1, r2] = await Promise.all([
      a1.patch(`${API}/users/${f.admin2.id}`).send({ appRole: 'MEMBER' }),
      a2.patch(`${API}/users/${f.admin.id}`).send({ appRole: 'MEMBER' }),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.error.code).toBe('LAST_ADMIN');
    expect(await prisma.user.count({ where: { appRole: 'ADMIN', isActive: true } })).toBe(1);
  });

  it('TC-1.10-11 an unknown UUID is 404 NOT_FOUND, a malformed one is 400 VALIDATION_ERROR', async () => {
    const admin = await loginAs(app, f.admin);
    const unknown = await admin
      .patch(`${API}/users/9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f`)
      .send({ name: 'X' });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('NOT_FOUND');
    const malformed = await admin.patch(`${API}/users/not-a-uuid`).send({ name: 'X' });
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('an empty body is 400 VALIDATION_ERROR', async () => {
    const admin = await loginAs(app, f.admin);
    expect((await admin.patch(`${API}/users/${f.member.id}`).send({})).status).toBe(400);
  });
});

describe('Admin-only checks (AU-R9)', () => {
  it('TC-1.10-12 a Member gets 403 FORBIDDEN on PATCH, deactivate, reactivate and reset-password', async () => {
    const member = await loginAs(app, f.member);
    const target = f.admin2.id;
    const calls = [
      member.patch(`${API}/users/${target}`).send({ name: 'Hacked' }),
      member.post(`${API}/users/${target}/deactivate`),
      member.post(`${API}/users/${target}/reactivate`),
      member.post(`${API}/users/${target}/reset-password`).send({ temporaryPassword: 'temporary-pass-1' }),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('no session is 401 on every admin endpoint', async () => {
    const id = f.member.id;
    for (const res of [
      await request(app).patch(`${API}/users/${id}`).send({ name: 'X' }),
      await request(app).post(`${API}/users/${id}/deactivate`),
      await request(app).post(`${API}/users/${id}/reactivate`),
      await request(app)
        .post(`${API}/users/${id}/reset-password`)
        .send({ temporaryPassword: 'temporary-pass-1' }),
    ]) {
      expect(res.status).toBe(401);
    }
  });
});

describe('POST /users/:id/deactivate (UC-8)', () => {
  it('TC-1.10-13 deactivates, ends the user’s sessions and blocks their login', async () => {
    const memberAgent = await loginAs(app, f.member);
    const admin = await loginAs(app, f.admin);

    const res = await admin.post(`${API}/users/${f.member.id}/deactivate`);
    expect(res.status).toBe(200);
    expect(res.body.isActive).toBe(false);
    expect(res.body.deactivatedAt).toEqual(expect.any(String));

    expect((await memberAgent.get(`${API}/auth/me`)).status).toBe(401);
    expect((await login(f.member.email, f.member.password)).status).toBe(401);
    expect(await prisma.session.count({ where: { userId: f.member.id } })).toBe(0);
  });

  it('TC-1.10-14 emits user.deactivated exactly once, after the commit', async () => {
    const seenActive: boolean[] = [];
    const listener = vi.fn(async ({ userId }: { userId: string }) => {
      const row = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      seenActive.push(row.isActive);
    });
    t.eventBus.on('user.deactivated', listener);

    const admin = await loginAs(app, f.admin);
    await admin.post(`${API}/users/${f.member.id}/deactivate`);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ userId: f.member.id });
    // The listener already saw the committed state.
    await vi.waitFor(() => expect(seenActive).toEqual([false]));
  });

  it('TC-1.10-15 deactivating an inactive user is a no-op: 200, no event', async () => {
    const listener = vi.fn();
    const off = t.eventBus.on('user.deactivated', listener);
    const admin = await loginAs(app, f.admin);
    const res = await admin.post(`${API}/users/${f.inactive.id}/deactivate`);
    off();
    expect(res.status).toBe(200);
    expect(res.body.isActive).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it('TC-1.10-16 an Admin deactivating themself is 409 SELF_ACTION_NOT_ALLOWED', async () => {
    const admin = await loginAs(app, f.admin);
    const res = await admin.post(`${API}/users/${f.admin.id}/deactivate`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SELF_ACTION_NOT_ALLOWED');
  });

  it('TC-1.10-17 an Incident Commander cannot be deactivated; the error lists the incidents', async () => {
    commanding.set(f.member.id, [{ id: 'incident-1', number: 'INC-0001' }]);
    const admin = await loginAs(app, f.admin);
    const res = await admin.post(`${API}/users/${f.member.id}/deactivate`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('USER_IS_COMMANDER');
    expect(JSON.stringify(res.body.error.details)).toContain('INC-0001');

    const row = await prisma.user.findUniqueOrThrow({ where: { id: f.member.id } });
    expect(row.isActive).toBe(true);
  });

  it('TC-1.10-18 two Admins deactivating each other at the same time: one wins, one gets 409 LAST_ADMIN', async () => {
    const a1 = await loginAs(app, f.admin);
    const a2 = await loginAs(app, f.admin2);
    const [r1, r2] = await Promise.all([
      a1.post(`${API}/users/${f.admin2.id}/deactivate`),
      a2.post(`${API}/users/${f.admin.id}/deactivate`),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.error.code).toBe('LAST_ADMIN');
    expect(await prisma.user.count({ where: { appRole: 'ADMIN', isActive: true } })).toBe(1);
  });
});

describe('POST /users/:id/reactivate (UC-8)', () => {
  it('TC-1.10-19 reactivates; the user logs in with their old password', async () => {
    const admin = await loginAs(app, f.admin);
    const res = await admin.post(`${API}/users/${f.inactive.id}/reactivate`);
    expect(res.status).toBe(200);
    expect(res.body.isActive).toBe(true);
    expect(res.body.deactivatedAt).toBeNull();
    expect((await login(f.inactive.email, f.inactive.password)).status).toBe(200);
  });

  it('TC-1.10-20 reactivating an active user is a no-op: 200, no change', async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: f.member.id } });
    const admin = await loginAs(app, f.admin);
    const res = await admin.post(`${API}/users/${f.member.id}/reactivate`);
    expect(res.status).toBe(200);
    expect(res.body.isActive).toBe(true);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: f.member.id } });
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });
});

describe('POST /users/:id/reset-password (UC-9)', () => {
  const temp = 'temporary-pass-2';

  it('TC-1.10-21 resets: other sessions end, old password stops working, temp password forces a change', async () => {
    const memberAgent = await loginAs(app, f.member);
    const admin = await loginAs(app, f.admin);

    const res = await admin
      .post(`${API}/users/${f.member.id}/reset-password`)
      .send({ temporaryPassword: temp });
    expect(res.status).toBe(204);

    expect((await memberAgent.get(`${API}/auth/me`)).status).toBe(401);
    expect((await login(f.member.email, f.member.password)).status).toBe(401);
    const withTemp = await login(f.member.email, temp);
    expect(withTemp.status).toBe(200);
    expect(withTemp.body.mustChangePassword).toBe(true);
  });

  it('TC-1.10-22 an Admin resetting their own password this way is 409 SELF_ACTION_NOT_ALLOWED', async () => {
    const admin = await loginAs(app, f.admin);
    const res = await admin
      .post(`${API}/users/${f.admin.id}/reset-password`)
      .send({ temporaryPassword: temp });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SELF_ACTION_NOT_ALLOWED');
  });

  it('an unknown user is 404 and a short password is 400', async () => {
    const admin = await loginAs(app, f.admin);
    const unknown = await admin
      .post(`${API}/users/9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f/reset-password`)
      .send({ temporaryPassword: temp });
    expect(unknown.status).toBe(404);
    const short = await admin
      .post(`${API}/users/${f.member.id}/reset-password`)
      .send({ temporaryPassword: 'short77' });
    expect(short.status).toBe(400);
  });
});

describe('admin action logs (spec section 10)', () => {
  it('TC-1.10-23 every admin action logs one info line with event, actorId and targetUserId, and no passwords', async () => {
    const admin = await loginAs(app, f.admin);
    t.logs.lines.length = 0;

    const created = await admin.post(`${API}/users`).send(newUser);
    await admin.patch(`${API}/users/${f.member.id}`).send({ name: 'Renamed' });
    await admin.post(`${API}/users/${f.member.id}/deactivate`);
    await admin.post(`${API}/users/${f.member.id}/reactivate`);
    await admin
      .post(`${API}/users/${f.member.id}/reset-password`)
      .send({ temporaryPassword: 'temporary-pass-3' });

    const actions = t.logs
      .records()
      .filter((r) => typeof r.event === 'string' && String(r.event).startsWith('user.'));
    expect(actions.map((r) => r.event)).toEqual([
      'user.created',
      'user.updated',
      'user.deactivated',
      'user.reactivated',
      'user.password-reset',
    ]);
    for (const r of actions) {
      expect(r.level).toBe(30);
      expect(r.actorId).toBe(f.admin.id);
      expect(r.targetUserId).toEqual(expect.any(String));
    }
    expect(actions[0]!.targetUserId).toBe(created.body.id);

    const text = t.logs.text();
    expect(text).not.toContain(newUser.temporaryPassword);
    expect(text).not.toContain('temporary-pass-3');
  });
});
