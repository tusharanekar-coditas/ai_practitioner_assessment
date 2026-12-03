import type { PrismaClient } from '@prisma/client';
import type { Tx } from '../../src/common/db';

/** A one-shot pause point: the paused side calls `wait()`, the test calls `release()`. */
export interface Gate {
  /** Resolves when the paused side has reached the gate. */
  reached: Promise<void>;
  /** Called by the code that pauses. Resolves after `release()`. */
  wait(): Promise<void>;
  release(): void;
}

export function createGate(): Gate {
  let markReached!: () => void;
  let open!: () => void;
  const reached = new Promise<void>((resolve) => {
    markReached = resolve;
  });
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    reached,
    wait() {
      markReached();
      return opened;
    },
    release: open,
  };
}

/** Runs the callbacks at the same time and returns every outcome (rejections included), in argument order. */
export function inParallel<T extends readonly (() => Promise<unknown>)[]>(
  ...tasks: T
): Promise<{ [K in keyof T]: PromiseSettledResult<Awaited<ReturnType<T[K]>>> }> {
  return Promise.allSettled(tasks.map((t) => t())) as never;
}

/**
 * Starts an interactive transaction, runs `work`, then holds the transaction open (locks kept) until the gate is
 * released. The transaction commits when `finish` is true, else it rolls back. The returned promise settles when the
 * transaction ends; `gate.reached` says when `work` is done and the transaction is being held.
 */
export function holdTransaction<T>(
  prisma: PrismaClient,
  gate: Gate,
  work: (tx: Tx) => Promise<T>,
  finish: 'commit' | 'rollback' = 'commit',
): Promise<T> {
  class Rollback extends Error {}
  let result!: T;
  return prisma
    .$transaction(
      async (tx) => {
        result = await work(tx);
        await gate.wait();
        if (finish === 'rollback') throw new Rollback('rollback');
      },
      { timeout: 30_000, maxWait: 30_000 },
    )
    .then(
      () => result,
      (err: unknown) => {
        if (err instanceof Rollback) return result;
        throw err;
      },
    );
}

/** Gives a blocked request time to reach its lock wait before the test lets the holder go. */
export const settle = (ms = 300) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs a scenario `RACE_RUNS` times (default 20, TC-1.10-08), each run on a fresh world. */
export const RACE_RUNS = Number(process.env.RACE_RUNS ?? 20);

/** Small deterministic pseudo-random generator (mulberry32) so a failing random run can be replayed. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
