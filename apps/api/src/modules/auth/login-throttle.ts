import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import type { Clock } from '../../common/clock';
import { SERIALIZATION_FAILURE, UNIQUE_VIOLATION, isPrismaError } from '../../common/db';
import type { TransactionRunner } from '../../common/db';
import type { ThrottleState } from './auth.domain';
import { EMPTY_THROTTLE_STATE, isLocked, nextThrottleState, normalizeEmail } from './auth.domain';

export interface LoginThrottle {
  /** Is this email locked right now? (Call before checking the password.) */
  check(email: string): Promise<{ locked: boolean; retryAfterSeconds: number }>;
  /** Records a failed login (also for emails that don't exist, so accounts can't be probed). */
  recordFailure(email: string): Promise<ThrottleState>;
  /** A successful login clears the count. */
  clear(email: string): Promise<void>;
}

export interface LoginThrottleDeps {
  prisma: PrismaClient;
  clock: Clock;
  transactions: TransactionRunner;
}

/** Failed-login tracking per normalized email, stored in `login_throttles` (AU-R4, plan section 4.3). */
export function createLoginThrottle({ prisma, clock, transactions }: LoginThrottleDeps): LoginThrottle {
  return {
    async check(rawEmail) {
      const email = normalizeEmail(rawEmail);
      const row = await prisma.loginThrottle.findUnique({ where: { email } });
      if (!row) return { locked: false, retryAfterSeconds: 0 };
      return isLocked(row, clock());
    },

    recordFailure(rawEmail) {
      const email = normalizeEmail(rawEmail);
      // Read-modify-write under Serializable, so parallel guesses can't undercount.
      return transactions.run(
        async (tx) => {
          const row = await tx.loginThrottle.findUnique({ where: { email } });
          const current: ThrottleState = row ?? EMPTY_THROTTLE_STATE;
          const next = nextThrottleState(current, 'failure', clock());
          const data = {
            failedCount: next.failedCount,
            windowStart: next.windowStart,
            lockedUntil: next.lockedUntil,
          };
          await tx.loginThrottle.upsert({ where: { email }, create: { email, ...data }, update: data });
          return next;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          retries: 8,
          retryOn: (err) => isPrismaError(err, SERIALIZATION_FAILURE) || isPrismaError(err, UNIQUE_VIOLATION),
        },
      );
    },

    async clear(rawEmail) {
      await prisma.loginThrottle.deleteMany({ where: { email: normalizeEmail(rawEmail) } });
    },
  };
}
