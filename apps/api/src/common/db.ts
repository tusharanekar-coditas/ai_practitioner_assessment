import { Prisma, PrismaClient } from '@prisma/client';
import type { EventBus } from './event-bus';
import { PendingEvents } from './event-bus';

/** Transaction client passed as the first argument of every function that takes one (CONTEXT.md section 10 C3). */
export type Tx = Prisma.TransactionClient;
/** Either the root client or a transaction client. */
export type Db = PrismaClient | Tx;

/** One Prisma client per process. */
export function createPrismaClient(databaseUrl?: string): PrismaClient {
  return new PrismaClient(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : undefined);
}

/** Prisma error code for serialization failures and deadlocks. */
export const SERIALIZATION_FAILURE = 'P2034';
/** Prisma error code for unique constraint violations. */
export const UNIQUE_VIOLATION = 'P2002';

export function isPrismaError(err: unknown, code: string): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === code;
}

export interface TransactionOptions {
  /** Defaults to the database default (Read Committed). Use `Serializable` for check-then-write rules. */
  isolationLevel?: Prisma.TransactionIsolationLevel;
  /** Extra attempts after a retryable failure. Default 0. */
  retries?: number;
  /** Which errors to retry. Default: serialization failures only. */
  retryOn?: (err: unknown) => boolean;
}

/**
 * The after-commit queue of each running transaction, found through its `tx` client. This is what lets
 * `timelineService.record(tx, input)` queue its event without taking the queue as an argument (contract C3).
 */
const pendingByTx = new WeakMap<object, PendingEvents>();

/** The after-commit queue of a transaction started by `TransactionRunner.run`, or `undefined` for any other client. */
export function pendingEventsFor(tx: Tx): PendingEvents | undefined {
  return pendingByTx.get(tx);
}

export interface TransactionRunner {
  /**
   * Runs `fn` in one DB transaction. Events queued on `events` are delivered on the bus once, after commit.
   * On rollback they are discarded. A retried attempt starts with an empty queue.
   */
  run<T>(fn: (tx: Tx, events: PendingEvents) => Promise<T>, options?: TransactionOptions): Promise<T>;
}

export function createTransactionRunner(prisma: PrismaClient, bus: EventBus): TransactionRunner {
  return {
    async run(fn, options = {}) {
      const {
        isolationLevel,
        retries = 0,
        retryOn = (err) => isPrismaError(err, SERIALIZATION_FAILURE),
      } = options;
      for (let attempt = 0; ; attempt++) {
        const events = new PendingEvents();
        try {
          const result = await prisma.$transaction(
            (tx) => {
              pendingByTx.set(tx, events);
              return fn(tx, events);
            },
            isolationLevel ? { isolationLevel } : undefined,
          );
          events.flush(bus);
          return result;
        } catch (err) {
          events.discard();
          if (attempt < retries && retryOn(err)) continue;
          throw err;
        }
      }
    },
  };
}
