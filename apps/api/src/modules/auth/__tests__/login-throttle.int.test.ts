import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTransactionRunner } from '../../../common/db';
import { EventBus } from '../../../common/event-bus';
import { createFakeClock } from '../../../../test/helpers/app';
import { disconnect, testPrisma, truncate } from '../../../../test/helpers/db';
import { createLoginThrottle } from '../login-throttle';

const prisma = testPrisma();
const clock = createFakeClock();
const throttle = createLoginThrottle({
  prisma,
  clock,
  transactions: createTransactionRunner(prisma, new EventBus()),
});

const MIN = 60 * 1000;
const email = 'member@x.test';

async function fail(times: number, who = email) {
  for (let i = 0; i < times; i++) await throttle.recordFailure(who);
}

beforeEach(async () => {
  await truncate(['login_throttles']);
});
afterAll(disconnect);

describe('login throttle (AU-R4)', () => {
  it('locks on the 5th failure and refuses while locked', async () => {
    await fail(4);
    expect((await throttle.check(email)).locked).toBe(false);
    await fail(1);
    const status = await throttle.check(email);
    expect(status.locked).toBe(true);
    expect(status.retryAfterSeconds).toBe(900);
  });

  it('unlocks after 15 minutes', async () => {
    await fail(5);
    clock.advance(15 * MIN);
    expect((await throttle.check(email)).locked).toBe(false);
  });

  it('still reports locked just before the 15 minutes end, with the remaining seconds', async () => {
    await fail(5);
    clock.advance(10 * MIN);
    expect(await throttle.check(email)).toEqual({ locked: true, retryAfterSeconds: 300 });
  });

  it('a window older than 15 minutes starts over (TC-1.7-06)', async () => {
    await fail(4);
    clock.advance(16 * MIN);
    await fail(4);
    expect((await throttle.check(email)).locked).toBe(false);
  });

  it('a success clears the count (TC-1.7-04)', async () => {
    await fail(3);
    await throttle.clear(email);
    await fail(4);
    expect((await throttle.check(email)).locked).toBe(false);
  });

  it('email variants share one counter (TC-1.7-05)', async () => {
    await throttle.recordFailure('Member@x.test');
    await throttle.recordFailure('member@x.test ');
    await throttle.recordFailure('MEMBER@X.TEST');
    await throttle.recordFailure(' member@x.test');
    await throttle.recordFailure('member@X.test');
    expect((await throttle.check('member@x.test')).locked).toBe(true);
    expect(await prisma.loginThrottle.count()).toBe(1);
  });

  it('throttles emails that have no account (TC-1.7-03)', async () => {
    await fail(5, 'ghost@x.test');
    expect((await throttle.check('ghost@x.test')).locked).toBe(true);
    expect((await throttle.check(email)).locked).toBe(false);
  });

  it('parallel failures are all counted and the lock survives them', async () => {
    await Promise.all(Array.from({ length: 6 }, () => throttle.recordFailure(email)));
    expect((await throttle.check(email)).locked).toBe(true);
  });

  it('check on an unknown email is not locked', async () => {
    expect(await throttle.check('nobody@x.test')).toEqual({ locked: false, retryAfterSeconds: 0 });
  });
});
