import type { PrismaClient } from '@prisma/client';
import type { Db } from '../../common/db';
import type { PrismaSessionStore } from './session.store';

export interface SessionService {
  /** Ends every session of a user (AU-R11, AU-R12). Pass `tx` to do it inside a transaction. */
  destroyAllForUser(userId: string, tx?: Db): Promise<number>;
  /** Ends all sessions of a user except `keepSid` (AU-R8). */
  destroyOthers(userId: string, keepSid: string, tx?: Db): Promise<number>;
  /** Removes expired rows. Returns how many. */
  deleteExpired(): Promise<number>;
}

export function createSessionService(prisma: PrismaClient, store: PrismaSessionStore): SessionService {
  return {
    async destroyAllForUser(userId, tx = prisma) {
      const { count } = await tx.session.deleteMany({ where: { userId } });
      return count;
    },
    async destroyOthers(userId, keepSid, tx = prisma) {
      const { count } = await tx.session.deleteMany({ where: { userId, sid: { not: keepSid } } });
      return count;
    },
    deleteExpired: () => store.deleteExpired(),
  };
}
