import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { createTransactionRunner, pendingEventsFor } from '../db';
import { EventBus } from '../event-bus';

/** Minimal stand-in for Prisma: `$transaction(fn)` runs `fn`; a throw means rollback. */
const fakePrisma = {
  $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn({}),
} as unknown as PrismaClient;

describe('event bus and transaction runner', () => {
  it('TC-0.5-08 delivers a queued event once after commit', async () => {
    const bus = new EventBus();
    const listener = vi.fn();
    bus.on('user.deactivated', listener);

    const runner = createTransactionRunner(fakePrisma, bus);
    await runner.run(async (_tx, events) => {
      events.queue('user.deactivated', { userId: 'u1' });
      // Not delivered while the transaction is still open.
      expect(listener).not.toHaveBeenCalled();
    });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ userId: 'u1' });
  });

  it('TC-0.5-08 never delivers a queued event when the transaction rolls back', async () => {
    const bus = new EventBus();
    const listener = vi.fn();
    bus.on('user.deactivated', listener);

    const runner = createTransactionRunner(fakePrisma, bus);
    await expect(
      runner.run(async (_tx, events) => {
        events.queue('user.deactivated', { userId: 'u1' });
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');

    expect(listener).not.toHaveBeenCalled();
  });

  it('a retried attempt starts with an empty queue (one delivery in total)', async () => {
    const bus = new EventBus();
    const listener = vi.fn();
    bus.on('user.deactivated', listener);
    const runner = createTransactionRunner(fakePrisma, bus);

    let attempts = 0;
    await runner.run(
      async (_tx, events) => {
        attempts++;
        events.queue('user.deactivated', { userId: 'u1' });
        if (attempts === 1) throw new Error('retry me');
      },
      { retries: 1, retryOn: () => true },
    );

    expect(attempts).toBe(2);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('a throwing listener does not break the emitter and is reported', () => {
    const onError = vi.fn();
    const bus = new EventBus(onError);
    const good = vi.fn();
    bus.on('user.deactivated', () => {
      throw new Error('listener bug');
    });
    bus.on('user.deactivated', good);

    expect(() => bus.emit('user.deactivated', { userId: 'u1' })).not.toThrow();
    expect(good).toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
  });

  it('unsubscribe stops delivery', () => {
    const bus = new EventBus();
    const listener = vi.fn();
    const off = bus.on('user.deactivated', listener);
    off();
    bus.emit('user.deactivated', { userId: 'u1' });
    expect(listener).not.toHaveBeenCalled();
  });

  it('pendingEventsFor finds the queue of the transaction the runner started, and nothing for other clients', async () => {
    const runner = createTransactionRunner(fakePrisma, new EventBus());
    await runner.run(async (tx, events) => {
      expect(pendingEventsFor(tx)).toBe(events);
    });
    expect(pendingEventsFor({} as never)).toBeUndefined();
  });
});
