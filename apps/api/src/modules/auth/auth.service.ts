import { AuthErrorCode } from '@im/shared';
import type { UserDetail } from '@im/shared';
import type { PrismaClient } from '@prisma/client';
import type { Clock } from '../../common/clock';
import { AppError, notFound, tooManyRequests } from '../../common/errors';
import { normalizeEmail } from './auth.domain';
import type { LoginThrottle } from './login-throttle';
import type { PasswordHasher } from './password';
import { toUserDetail, usersRepository } from './users.repository';

export interface AuthServiceDeps {
  prisma: PrismaClient;
  clock: Clock;
  throttle: LoginThrottle;
  passwords: PasswordHasher;
}

export interface AuthService {
  /**
   * Checks credentials (UC-1). Wrong password, unknown email and inactive user all give the same
   * `401 INVALID_CREDENTIALS` (AU-R3) and count toward the throttle (AU-R4). The caller starts the session.
   */
  authenticate(input: { email: string; password: string }): Promise<UserDetail>;
  /** The `UserDetail` of the logged-in user (UC-4). */
  getMe(userId: string): Promise<UserDetail>;
}

export function createAuthService({ prisma, clock, throttle, passwords }: AuthServiceDeps): AuthService {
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
  };
}
