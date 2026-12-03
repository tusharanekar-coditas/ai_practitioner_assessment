import type { SessionData } from 'express-session';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createFakeClock } from '../../../../test/helpers/app';
import { disconnect, testPrisma, truncate } from '../../../../test/helpers/db';
import { createSessionService } from '../session.service';
import { PrismaSessionStore } from '../session.store';

const prisma = testPrisma();
const clock = createFakeClock();
const store = new PrismaSessionStore(prisma, clock);
const sessions = createSessionService(prisma, store);

const HOUR = 60 * 60 * 1000;

/** Builds the session payload `express-session` hands to the store. */
function payload(userId: string | undefined, expires: Date): SessionData {
  return { userId, cookie: { originalMaxAge: 12 * HOUR, expires } } as unknown as SessionData;
}

const get = (sid: string) =>
  new Promise<SessionData | null | undefined>((resolve, reject) =>
    store.get(sid, (err, s) => (err ? reject(err as Error) : resolve(s))),
  );
const set = (sid: string, s: SessionData) =>
  new Promise<void>((resolve, reject) =>
    store.set(sid, s, (err) => (err ? reject(err as Error) : resolve())),
  );
const touch = (sid: string, s: SessionData) =>
  new Promise<void>((resolve, reject) =>
    store.touch(sid, s, (err) => (err ? reject(err as Error) : resolve())),
  );
const destroy = (sid: string) =>
  new Promise<void>((resolve, reject) =>
    store.destroy(sid, (err) => (err ? reject(err as Error) : resolve())),
  );

async function makeUser(email: string): Promise<string> {
  const user = await prisma.user.create({ data: { email, name: email, passwordHash: 'h' } });
  return user.id;
}
const rowCount = (where: object = {}) => prisma.session.count({ where });

let u1: string;
let u2: string;

beforeEach(async () => {
  await truncate(['users', 'sessions']);
  u1 = await makeUser('u1@x.test');
  u2 = await makeUser('u2@x.test');
});
afterAll(disconnect);

describe('PrismaSessionStore', () => {
  it('TC-1.5-01 set then get returns the same data and fills the user_id column', async () => {
    const expires = new Date(clock().getTime() + 12 * HOUR);
    await set('sid1', payload(u1, expires));

    const loaded = await get('sid1');
    expect(loaded).toMatchObject({ userId: u1 });
    const row = await prisma.session.findUniqueOrThrow({ where: { sid: 'sid1' } });
    expect(row.userId).toBe(u1);
    expect(row.expiresAt.getTime()).toBe(expires.getTime());
  });

  it('a session without a user (not logged in) is stored with a null user_id', async () => {
    await set('anon', payload(undefined, new Date(clock().getTime() + HOUR)));
    const row = await prisma.session.findUniqueOrThrow({ where: { sid: 'anon' } });
    expect(row.userId).toBeNull();
  });

  it('get on an unknown sid returns null', async () => {
    expect(await get('nope')).toBeNull();
  });

  it('TC-1.5-02 get ignores a row whose expiresAt is in the past', async () => {
    await set('old', payload(u1, new Date(clock().getTime() - 1000)));
    expect(await get('old')).toBeNull();
  });

  it('TC-1.5-03 touch moves expiresAt later', async () => {
    await set('sid1', payload(u1, new Date(clock().getTime() + HOUR)));
    const later = new Date(clock().getTime() + 12 * HOUR);
    await touch('sid1', payload(u1, later));
    const row = await prisma.session.findUniqueOrThrow({ where: { sid: 'sid1' } });
    expect(row.expiresAt.getTime()).toBe(later.getTime());
  });

  it('touch on an unknown sid does nothing', async () => {
    await expect(touch('nope', payload(u1, new Date(clock().getTime() + HOUR)))).resolves.toBeUndefined();
    expect(await rowCount()).toBe(0);
  });

  it('falls back to now + TTL when the cookie has no expiry', async () => {
    await set('sid1', { userId: u1, cookie: {} } as unknown as SessionData);
    const row = await prisma.session.findUniqueOrThrow({ where: { sid: 'sid1' } });
    expect(row.expiresAt.getTime()).toBe(clock().getTime() + 12 * HOUR);
  });

  it('TC-1.5-04 destroy removes the row (and is fine for a missing one)', async () => {
    await set('sid1', payload(u1, new Date(clock().getTime() + HOUR)));
    await destroy('sid1');
    expect(await rowCount()).toBe(0);
    await expect(destroy('sid1')).resolves.toBeUndefined();
  });

  it('TC-1.5-05 destroyAllForUser removes only that user’s sessions', async () => {
    const expires = new Date(clock().getTime() + HOUR);
    await set('a', payload(u1, expires));
    await set('b', payload(u1, expires));
    await set('c', payload(u2, expires));

    expect(await sessions.destroyAllForUser(u1)).toBe(2);
    expect(await prisma.session.findMany({ select: { sid: true } })).toEqual([{ sid: 'c' }]);
  });

  it('TC-1.5-06 destroyOthers keeps only the given session', async () => {
    const expires = new Date(clock().getTime() + HOUR);
    await set('sidA', payload(u1, expires));
    await set('sidB', payload(u1, expires));
    await set('other', payload(u2, expires));

    expect(await sessions.destroyOthers(u1, 'sidA')).toBe(1);
    const left = (await prisma.session.findMany({ select: { sid: true } })).map((r) => r.sid).sort();
    expect(left).toEqual(['other', 'sidA']);
  });

  it('destroyAllForUser works inside a transaction', async () => {
    await set('a', payload(u1, new Date(clock().getTime() + HOUR)));
    await prisma.$transaction(async (tx) => {
      await sessions.destroyAllForUser(u1, tx);
    });
    expect(await rowCount()).toBe(0);
  });

  it('TC-1.5-07 cleanup deletes only expired rows', async () => {
    await set('expired', payload(u1, new Date(clock().getTime() - HOUR)));
    await set('live', payload(u1, new Date(clock().getTime() + HOUR)));

    expect(await sessions.deleteExpired()).toBe(1);
    expect(await prisma.session.findMany({ select: { sid: true } })).toEqual([{ sid: 'live' }]);
  });
});
