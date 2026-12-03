import { AuthErrorCode } from '@im/shared';
import type { UserDetail } from '@im/shared';
import type { PrismaClient } from '@prisma/client';
import type { Clock } from '../../common/clock';
import type { TransactionRunner } from '../../common/db';
import { AppError, badRequest, notFound, tooManyRequests } from '../../common/errors';
import { normalizeEmail } from './auth.domain';
import type { LoginThrottle } from './login-throttle';
import type { PasswordHasher } from './password';
import type { SessionService } from './session.service';
import { toUserDetail, usersRepository } from './users.repository';

export interface AuthServiceDeps {
  prisma: PrismaClient;
  clock: Clock;
  throttle: LoginThrottle;
  passwords: PasswordHasher;
  sessionService: SessionService;
  transactions: TransactionRunner;
}

export interface AuthService {
  /**
   * Checks credentials (UC-1). Wrong password, unknown email and inactive user all give the same
   * `401 INVALID_CREDENTIALS` (AU-R3) and count toward the throttle (AU-R4). The caller starts the session.
   */
  authenticate(input: { email: string; password: string }): Promise<UserDetail>;
  /** The `UserDetail` of the logged-in user (UC-4). */
  getMe(userId: string): Promise<UserDetail>;
  /**
   * Changes the user's own password (UC-5). Ends all of the user's other sessions (AU-R8); `keepSid` is the
   * current one, which the caller then replaces with a fresh session.
   */
  changePassword(input: {
    userId: string;
    currentPassword: string;
    newPassword: string;
    keepSid: string;
  }): Promise<void>;
}

export function createAuthService({
  prisma,
  clock,
  throttle,
  passwords,
  sessionService,
  transactions,
}: AuthServiceDeps): AuthService {
  return {
    async authenticate({ email: rawEmail, password }) {
      const email = normalizeEmail(rawEmail);

      // A locked email is refused before the password is looked at, even if the password is right.
      const lock = await throttle.check(email);
      if (lock.locked) {
        throw tooManyRequests(lock.retryAfterSeconds, 'Too many failed attempts. Try again later.');
      }

      const user = await usersRepository.findByEmail(prisma, email);
      // Unknown email: same amount of work, so response time doesn't reveal which accounts exist.
      const passwordOk = user
        ? await passwords.verify(password, user.passwordHash)
        : await passwords.dummyVerify();

      if (!user || !passwordOk || !user.isActive) {
        await throttle.recordFailure(email);
        throw new AppError(401, AuthErrorCode.INVALID_CREDENTIALS, 'Invalid email or password');
      }

      await throttle.clear(email);
      const updated = await usersRepository.update(prisma, user.id, { lastLoginAt: clock() });
      return toUserDetail(updated);
    },

    async getMe(userId) {
      const user = await usersRepository.findById(prisma, userId);
      if (!user) throw notFound('User not found');
      return toUserDetail(user);
    },

    async changePassword({ userId, currentPassword, newPassword, keepSid }) {
      const user = await usersRepository.findById(prisma, userId);
      if (!user) throw notFound('User not found');

      if (!(await passwords.verify(currentPassword, user.passwordHash))) {
        throw badRequest('Current password is incorrect', undefined, AuthErrorCode.INVALID_CURRENT_PASSWORD);
      }
      if (await passwords.verify(newPassword, user.passwordHash)) {
        throw badRequest('New password must be different from the current one', {
          issues: [{ path: 'newPassword', message: 'New password must be different from the current one' }],
        });
      }

      const passwordHash = await passwords.hash(newPassword);
      await transactions.run(async (tx) => {
        await usersRepository.update(tx, userId, { passwordHash, mustChangePassword: false });
        await sessionService.destroyOthers(userId, keepSid, tx);
      });
    },
  };
}
