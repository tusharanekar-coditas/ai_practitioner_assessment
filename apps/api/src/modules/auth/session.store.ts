import type { Prisma, PrismaClient } from '@prisma/client';
import type { RequestHandler } from 'express';
import session from 'express-session';
import type { Clock } from '../../common/clock';
import type { Config } from '../../config';

declare module 'express-session' {
  interface SessionData {
    /** Set at login. `requireAuth` loads the user from this on every request. */
    userId?: string;
  }
}

export const SESSION_COOKIE_NAME = 'im.sid';
/** A2: sessions expire 12 hours after the last request (rolling). */
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

type SessionRecord = session.SessionData;

/**
 * `express-session` store on the `sessions` table (plan section 4.4). Besides the JSON payload it keeps the
 * user ID in its own column so all sessions of one user can be deleted (AU-R8, AU-R11, AU-R12).
 */
export class PrismaSessionStore extends session.Store {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly clock: Clock,
    private readonly ttlMs: number = SESSION_TTL_MS,
  ) {
    super();
  }

  override get(sid: string, callback: (err: unknown, session?: SessionRecord | null) => void): void {
    this.prisma.session
      .findUnique({ where: { sid } })
      // An expired row is treated as missing; the hourly cleanup removes it.
      .then((row) => {
        if (!row || row.expiresAt.getTime() <= this.clock().getTime()) callback(null, null);
        else callback(null, row.data as unknown as SessionRecord);
      })
      .catch((err: unknown) => callback(err));
  }

  override set(sid: string, sess: SessionRecord, callback?: (err?: unknown) => void): void {
    const userId = typeof sess.userId === 'string' ? sess.userId : null;
    const expiresAt = this.expiryOf(sess);
    // Round-trip through JSON so Date and Cookie objects become plain JSON values.
    const data = JSON.parse(JSON.stringify(sess)) as Prisma.InputJsonValue;
    this.prisma.session
      .upsert({
        where: { sid },
        create: { sid, userId, data, expiresAt },
        update: { userId, data, expiresAt },
      })
      .then(() => callback?.())
      .catch((err: unknown) => callback?.(err));
  }

  override touch(sid: string, sess: SessionRecord, callback?: (err?: unknown) => void): void {
    this.prisma.session
      .updateMany({ where: { sid }, data: { expiresAt: this.expiryOf(sess) } })
      .then(() => callback?.())
      .catch((err: unknown) => callback?.(err));
  }

  override destroy(sid: string, callback?: (err?: unknown) => void): void {
    this.prisma.session
      .deleteMany({ where: { sid } })
      .then(() => callback?.())
      .catch((err: unknown) => callback?.(err));
  }

  /** Deletes expired rows. Returns how many were removed. */
  async deleteExpired(): Promise<number> {
    const { count } = await this.prisma.session.deleteMany({ where: { expiresAt: { lte: this.clock() } } });
    return count;
  }

  /** Expiry from the cookie that `express-session` computed, or now + TTL. */
  private expiryOf(sess: SessionRecord): Date {
    const expires: unknown = sess.cookie?.expires;
    if (expires instanceof Date || typeof expires === 'string') {
      const date = new Date(expires);
      if (!Number.isNaN(date.getTime())) return date;
    }
    const maxAge = typeof sess.cookie?.maxAge === 'number' ? sess.cookie.maxAge : this.ttlMs;
    return new Date(this.clock().getTime() + maxAge);
  }
}

/** `express-session` with the options from plan section 4.4. */
export function createSessionMiddleware(config: Config, store: PrismaSessionStore): RequestHandler {
  return session({
    name: SESSION_COOKIE_NAME,
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    store,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.nodeEnv === 'production',
      maxAge: SESSION_TTL_MS,
    },
  });
}
