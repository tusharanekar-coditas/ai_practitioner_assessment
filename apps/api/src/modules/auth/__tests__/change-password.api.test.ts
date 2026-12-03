import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs, sessionCookieOf, sessionIdOf } from '../../../../test/helpers/auth';
import { disconnect, truncate } from '../../../../test/helpers/db';
import type { Fixtures } from '../../../../test/helpers/users';
import { createFixtures, createUser } from '../../../../test/helpers/users';

const t = createTestApp({
  extraRoutes: (api, services) => {
    api.get('/test/protected', services.requireAuth, (_req, res) => {
      res.json({ ok: true });
    });
  },
});
const { app, prisma } = t;
const NEW_PASSWORD = 'a-brand-new-password';

let f: Fixtures;

beforeEach(async () => {
  await truncate(['users', 'login_throttles']);
  f = await createFixtures();
  t.clock.set(new Date());
});
afterAll(disconnect);

const login = (email: string, password: string) =>
  request(app).post(`${API}/auth/login`).send({ email, password });

describe('POST /auth/change-password (UC-5)', () => {
  it('TC-1.9-01 changes the password: the old one stops working, the new one works', async () => {
    const agent = await loginAs(app, f.member);
    const res = await agent
      .post(`${API}/auth/change-password`)
      .send({ currentPassword: f.member.password, newPassword: NEW_PASSWORD });
    expect(res.status).toBe(204);

    expect((await login(f.member.email, f.member.password)).status).toBe(401);
    expect((await login(f.member.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('stores a new argon2id hash, never the plain text', async () => {
    const agent = await loginAs(app, f.member);
    await agent
      .post(`${API}/auth/change-password`)
      .send({ currentPassword: f.member.password, newPassword: NEW_PASSWORD });
    const row = await prisma.user.findUniqueOrThrow({ where: { id: f.member.id } });
    expect(row.passwordHash).not.toContain(NEW_PASSWORD);
    expect(row.passwordHash.startsWith('$argon2id$')).toBe(true);
  });

  it('TC-1.9-02 ends the other sessions of the user and keeps the current one working', async () => {
    const agentA = await loginAs(app, f.member);
    const agentB = await loginAs(app, f.member);
    expect((await agentB.get(`${API}/auth/me`)).status).toBe(200);

    const res = await agentA
      .post(`${API}/auth/change-password`)
      .send({ currentPassword: f.member.password, newPassword: NEW_PASSWORD });
    expect(res.status).toBe(204);

    expect((await agentB.get(`${API}/auth/me`)).status).toBe(401);
    expect((await agentA.get(`${API}/auth/me`)).status).toBe(200);
    expect(await prisma.session.count({ where: { userId: f.member.id } })).toBe(1);
  });

  it('TC-1.9-03 the current session gets a new ID', async () => {
    const loginRes = await login(f.member.email, f.member.password);
    const before = sessionIdOf(loginRes);

    const res = await request(app)
      .post(`${API}/auth/change-password`)
      .set('Cookie', sessionCookieOf(loginRes))
      .send({ currentPassword: f.member.password, newPassword: NEW_PASSWORD });
    expect(res.status).toBe(204);
    expect(sessionIdOf(res)).not.toBe(before);
    expect(await prisma.session.count({ where: { sid: before } })).toBe(0);
  });

  it('TC-1.9-04 a user who had to change the password can use the app afterwards', async () => {
    const forced = await createUser({ mustChangePassword: true });
    const agent = await loginAs(app, forced);
    expect((await agent.get(`${API}/test/protected`)).status).toBe(403);

    const res = await agent
      .post(`${API}/auth/change-password`)
      .send({ currentPassword: forced.password, newPassword: NEW_PASSWORD });
    expect(res.status).toBe(204);

    expect((await agent.get(`${API}/test/protected`)).status).toBe(200);
    const me = await agent.get(`${API}/auth/me`);
    expect(me.body.mustChangePassword).toBe(false);
  });

  it('TC-1.9-05 a wrong current password is 400 INVALID_CURRENT_PASSWORD and changes nothing', async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: f.member.id } });
    const agent = await loginAs(app, f.member);
    const res = await agent
      .post(`${API}/auth/change-password`)
      .send({ currentPassword: 'not-my-password', newPassword: NEW_PASSWORD });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_CURRENT_PASSWORD');

    const after = await prisma.user.findUniqueOrThrow({ where: { id: f.member.id } });
    expect(after.passwordHash).toBe(before.passwordHash);
  });

  it('TC-1.9-06 a new password equal to the current one is 400 VALIDATION_ERROR', async () => {
    const agent = await loginAs(app, f.member);
    const res = await agent
      .post(`${API}/auth/change-password`)
      .send({ currentPassword: f.member.password, newPassword: f.member.password });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-1.9-07 a 7-character new password is 400 VALIDATION_ERROR', async () => {
    const agent = await loginAs(app, f.member);
    const res = await agent
      .post(`${API}/auth/change-password`)
      .send({ currentPassword: f.member.password, newPassword: 'short77' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-1.9-08 without a session it is 401', async () => {
    const res = await request(app)
      .post(`${API}/auth/change-password`)
      .send({ currentPassword: f.member.password, newPassword: NEW_PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});
