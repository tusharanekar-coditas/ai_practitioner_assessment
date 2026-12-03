import type { PrismaClient } from '@prisma/client';
import type { Request, RequestHandler } from 'express';
import { forbidden, unauthenticated } from '../../../common/errors';
import { isAllowedWhilePasswordChangeRequired } from '../auth.domain';
import { usersRepository } from '../users.repository';

/** Ends the session of the current request (removes its row). Never throws. */
function destroySession(req: Request): Promise<void> {
  return new Promise((resolve) => {
    if (!req.session) return resolve();
    req.session.destroy(() => resolve());
  });
}

/**
 * Rejects requests without a valid session with `401 UNAUTHENTICATED`, enforces AU-R6 (forced password change)
 * and puts `req.user` on the request. The user is loaded on every request, so a deactivation or password reset
 * applies at once (plan section 4.5).
 */
export function createRequireAuth(prisma: PrismaClient): RequestHandler {
  return async (req, _res, next) => {
    const userId = req.session?.userId;
    if (!userId) return next(unauthenticated());

    const user = await usersRepository.findById(prisma, userId);
    if (!user || !user.isActive) {
      await destroySession(req);
      return next(unauthenticated());
    }

    if (
      user.mustChangePassword &&
      !isAllowedWhilePasswordChangeRequired(req.method, `${req.baseUrl}${req.path}`)
    ) {
      return next(forbidden('You must change your password first', 'PASSWORD_CHANGE_REQUIRED'));
    }

    req.user = { id: user.id, name: user.name, email: user.email, appRole: user.appRole };
    next();
  };
}
