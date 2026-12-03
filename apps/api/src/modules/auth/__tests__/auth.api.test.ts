import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs, sessionCookieOf, sessionIdOf } from '../../../../test/helpers/auth';
import { disconnect, truncate } from '../../../../test/helpers/db';
import type { Fixtures } from '../../../../test/helpers/users';
import { createFixtures, createUser } from '../../../../test/helpers/users';
import { defaultPasswordHasher } from '../password';

const dummyVerify = vi.fn(defaultPasswordHasher.dummyVerify);
const t = createTestApp({
  passwords: { ...defaultPasswordHasher, dummyVerify },
  extraRoutes: (api, services) => {
    // Stand-in for any module route behind requireAuth.
    api.get('/test/protected', services.requireAuth, (req, res) => {
      res.json({ userId: req.user?.id });
    });
  },
});
const { app, prisma } = t;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

let f: Fixtures;

beforeEach(async () => {
  await truncate(['users', 'login_throttles']);
  f = await createFixtures();
  dummyVerify.mockClear();
  t.clock.set(new Date());
  t.logs.lines.length = 0;
});
afterAll(disconnect);

const login = (email: string, password: string) =>
  request(app).post(`${API}/auth/login`).send({ email, password });

describe('POST /auth/login (UC-1)', () => {
  it('TC-1.8-01 logs in, sets the cookie, updates lastLoginAt, and returns UserDetail without the hash', async () => {
    const res = await login(f.member.email, f.member.password);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: f.member.id,
      email: 'member@x.test',
      name: 'Member One',
      appRole: 'MEMBER',
      isActive: true,
      mustChangePassword: false,
      deactivatedAt: null,
    });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    expect(res.body.lastLoginAt).toBe(t.clock().toISOString());
    expect(sessionCookieOf(res)).toMatch(/^im\.sid=/);

    const row = await prisma.user.findUniqueOrThrow({ where: { id: f.member.id } });
    expect(row.lastLoginAt?.toISOString()).toBe(t.clock().toISOString());
  });

  it('TC-1.8-02 ignores case and surrounding spaces in the email', async () => {
    const res = await login('  MEMBER@X.TEST ', f.member.password);
    expect(res.status).toBe(200);
  });

  it('TC-1.8-03 wrong password, unknown email and inactive user give identical 401 bodies', async () => {
    const wrongPassword = await login(f.member.email, 'wrong-password');
    const unknownEmail = await login('ghost@x.test', 'whatever123');
    const inactive = await login(f.inactive.email, f.inactive.password);

    for (const res of [wrongPassword, unknownEmail, inactive]) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    }
    expect(unknownEmail.body).toEqual(wrongPassword.body);
    expect(inactive.body).toEqual(wrongPassword.body);
  });

  it('TC-1.8-04 runs dummyVerify exactly once for an unknown email, and not for a known one', async () => {
    await login('ghost@x.test', 'whatever123');
    expect(dummyVerify).toHaveBeenCalledTimes(1);
    await login(f.member.email, 'wrong-password');
    expect(dummyVerify).toHaveBeenCalledTimes(1);
  });

  it('TC-1.8-05 a missing password field is 400 VALIDATION_ERROR', async () => {
    const res = await request(app).post(`${API}/auth/login`).send({ email: f.member.email });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-1.8-06 issues a new session ID on login and invalidates the old one', async () => {
    const first = await login(f.member.email, f.member.password);
    const oldCookie = sessionCookieOf(first);
    const oldSid = sessionIdOf(first);

    // Log in as someone else on the same browser (same cookie).
    const second = await request(app)
      .post(`${API}/auth/login`)
      .set('Cookie', oldCookie)
      .send({ email: f.admin.email, password: f.admin.password });
    expect(second.status).toBe(200);
    expect(sessionIdOf(second)).not.toBe(oldSid);

    const stale = await request(app).get(`${API}/auth/me`).set('Cookie', oldCookie);
    expect(stale.status).toBe(401);
    expect(await prisma.session.count({ where: { sid: oldSid } })).toBe(0);
  });

  it('TC-1.8-07 reports mustChangePassword: true', async () => {
    const forced = await createUser({ mustChangePassword: true });
    const res = await login(forced.email, forced.password);
    expect(res.status).toBe(200);
    expect(res.body.mustChangePassword).toBe(true);
  });

  it('TC-1.8-17 logs contain no password and no session ID', async () => {
    const res = await login(f.member.email, f.member.password);
    await login(f.member.email, 'wrong-password');
    const text = t.logs.text();
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toContain(f.member.password);
    expect(text).not.toContain('wrong-password');
    expect(text).not.toContain(sessionIdOf(res));
    expect(text).not.toContain('im.sid');
  });
});

describe('login throttle through the API (AU-R4)', () => {
  const failOnce = () => login(f.member.email, 'wrong-password');

  it('TC-1.7-01 five wrong passwords, then even the correct one gets 429', async () => {
    for (let i = 0; i < 5; i++) expect((await failOnce()).status).toBe(401);
    const locked = await login(f.member.email, f.member.password);
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
  });

  it('TC-1.7-02 after 15 minutes the correct password works again', async () => {
    for (let i = 0; i < 5; i++) await failOnce();
    t.clock.advance(15 * MIN);
    expect((await login(f.member.email, f.member.password)).status).toBe(200);
  });

  it('TC-1.7-03 five failures for an email with no account lock it too', async () => {
    for (let i = 0; i < 5; i++) expect((await login('ghost@x.test', 'whatever123')).status).toBe(401);
    expect((await login('ghost@x.test', 'whatever123')).status).toBe(429);
  });

  it('TC-1.7-04 a success in between resets the count', async () => {
    for (let i = 0; i < 3; i++) await failOnce();
    expect((await login(f.member.email, f.member.password)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await failOnce()).status).toBe(401);
    expect((await login(f.member.email, f.member.password)).status).toBe(200);
  });

  it('TC-1.7-05 email variants share one counter', async () => {
    for (const email of [
      'Member@x.test',
      'member@x.test ',
      'MEMBER@X.TEST',
      ' member@x.test',
      'member@X.test',
    ]) {
      await login(email, 'wrong-password');
    }
    expect((await login(f.member.email, f.member.password)).status).toBe(429);
  });

  it('TC-1.7-06 a window older than 15 minutes starts over', async () => {
    for (let i = 0; i < 4; i++) await failOnce();
    t.clock.advance(16 * MIN);
    for (let i = 0; i < 4; i++) await failOnce();
    expect((await login(f.member.email, f.member.password)).status).toBe(200);
  });

  it('TC-1.7-07 the 429 carries a Retry-After header in whole seconds, at most 900', async () => {
    for (let i = 0; i < 5; i++) await failOnce();
    const res = await login(f.member.email, f.member.password);
    expect(res.status).toBe(429);
    const retryAfter = res.headers['retry-after'];
    expect(retryAfter).toMatch(/^\d+$/);
    expect(Number(retryAfter)).toBeGreaterThan(0);
    expect(Number(retryAfter)).toBeLessThanOrEqual(900);
  });
});

describe('POST /auth/logout (UC-2) and GET /auth/me (UC-4)', () => {
  it('TC-1.8-08 logout clears the cookie and ends the session', async () => {
    const agent = await loginAs(app, f.member);
    const res = await agent.post(`${API}/auth/logout`);
    expect(res.status).toBe(204);
    const cookies = (res.headers['set-cookie'] as unknown as string[]).join(';');
    expect(cookies).toMatch(/im\.sid=;/);
    expect(cookies).toMatch(/Expires=Thu, 01 Jan 1970/);

    expect((await agent.get(`${API}/auth/me`)).status).toBe(401);
    expect(await prisma.session.count({ where: { userId: f.member.id } })).toBe(0);
  });

  it('TC-1.8-09 logout without a session is 204', async () => {
    expect((await request(app).post(`${API}/auth/logout`)).status).toBe(204);
  });

  it('TC-1.8-10 /auth/me returns UserDetail with a session and 401 without', async () => {
    const agent = await loginAs(app, f.admin);
    const ok = await agent.get(`${API}/auth/me`);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ id: f.admin.id, appRole: 'ADMIN', email: 'admin@x.test' });
    expect(JSON.stringify(ok.body)).not.toContain('passwordHash');

    const anon = await request(app).get(`${API}/auth/me`);
    expect(anon.status).toBe(401);
    expect(anon.body.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('access control (UC-3, AU-R1, AU-R6)', () => {
  it('TC-1.8-11 a protected route without a session is 401 UNAUTHENTICATED', async () => {
    const res = await request(app).get(`${API}/test/protected`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('a protected route with a session works and sees req.user', async () => {
    const agent = await loginAs(app, f.member);
    const res = await agent.get(`${API}/test/protected`);
    expect(res.status).toBe(200);
    expect(res.body.userId).toBe(f.member.id);
  });

  it('TC-1.8-12 a user deactivated in the DB gets 401 on the next request and loses the session row', async () => {
    const agent = await loginAs(app, f.member);
    expect(await prisma.session.count({ where: { userId: f.member.id } })).toBe(1);
    await prisma.user.update({ where: { id: f.member.id }, data: { isActive: false } });

    expect((await agent.get(`${API}/auth/me`)).status).toBe(401);
    expect(await prisma.session.count({ where: { userId: f.member.id } })).toBe(0);
  });

  it('TC-1.8-13 mustChangePassword: only /auth/me and logout work, the rest is 403 PASSWORD_CHANGE_REQUIRED', async () => {
    const forced = await createUser({ mustChangePassword: true });
    const agent = await loginAs(app, forced);

    const blocked = await agent.get(`${API}/test/protected`);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await agent.get(`${API}/auth/me`)).status).toBe(200);
    expect((await agent.post(`${API}/auth/logout`)).status).toBe(204);
  });
});

describe('Origin check (P3)', () => {
  it('TC-1.8-14 a login from a foreign Origin is 403 FORBIDDEN and creates no session', async () => {
    const res = await request(app)
      .post(`${API}/auth/login`)
      .set('Origin', 'https://evil.test')
      .send({ email: f.member.email, password: f.member.password });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(await prisma.session.count()).toBe(0);
  });

  it('TC-1.8-15 WEB_ORIGIN and a missing Origin are handled normally', async () => {
    const same = await request(app)
      .post(`${API}/auth/login`)
      .set('Origin', t.config.webOrigin)
      .send({ email: f.member.email, password: f.member.password });
    expect(same.status).toBe(200);
    expect((await login(f.member.email, f.member.password)).status).toBe(200);
  });

  it('TC-1.8-16 the check applies to state-changing methods only: GET /auth/me with a foreign Origin works', async () => {
    const agent = await loginAs(app, f.member);
    const res = await agent.get(`${API}/auth/me`).set('Origin', 'https://evil.test');
    expect(res.status).toBe(200);
  });
});

describe('session cookie and lifetime (A2)', () => {
  it('TC-1.5-08 login sets im.sid: HttpOnly, SameSite=Lax, expires in 12 h, not Secure', async () => {
    const before = Date.now();
    const res = await login(f.member.email, f.member.password);
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('im.sid='))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).not.toMatch(/Secure/);
    // express-session sends the lifetime as `Expires` (not `Max-Age`): 12 h from now.
    const expires = new Date(/Expires=([^;]+)/.exec(cookie)![1]!).getTime();
    expect(Math.abs(expires - (before + 12 * HOUR))).toBeLessThan(10_000);
  });

  it('TC-1.5-09 with NODE_ENV=production the cookie is Secure', async () => {
    const prod = createTestApp({ config: { nodeEnv: 'production' } });
    const res = await request(prod.app)
      .post(`${API}/auth/login`)
      .set('X-Forwarded-Proto', 'https')
      .send({ email: f.member.email, password: f.member.password });
    expect(res.status).toBe(200);
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('im.sid='))!;
    expect(cookie).toMatch(/Secure/);
  });

  it('TC-1.5-10 each request moves the session expiry forward (rolling)', async () => {
    const agent = await loginAs(app, f.member);
    const soon = new Date(Date.now() + HOUR);
    await prisma.session.updateMany({ where: { userId: f.member.id }, data: { expiresAt: soon } });

    expect((await agent.get(`${API}/auth/me`)).status).toBe(200);
    const row = await prisma.session.findFirstOrThrow({ where: { userId: f.member.id } });
    expect(row.expiresAt.getTime()).toBeGreaterThan(soon.getTime() + 10 * HOUR);
  });

  it('TC-1.5-11 a session past its expiry is 401', async () => {
    const agent = await loginAs(app, f.member);
    await prisma.session.updateMany({
      where: { userId: f.member.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const res = await agent.get(`${API}/auth/me`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});
