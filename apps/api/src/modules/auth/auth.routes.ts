import { changePasswordSchema, loginSchema } from '@im/shared';
import type { RequestHandler, Router } from 'express';
import { Router as createRouter } from 'express';
import { validate } from '../../common/validate';
import type { AuthController } from './auth.controller';

/**
 * `/auth/*`. Login and logout are public (logout without a session is a no-op `204`); everything after
 * `requireAuth` needs a valid session.
 */
export function createAuthRouter(controller: AuthController, requireAuth: RequestHandler): Router {
  const router = createRouter();

  router.post('/login', validate({ body: loginSchema }), controller.login);
  router.post('/logout', controller.logout);

  router.use(requireAuth);
  router.get('/me', controller.me);
  router.post('/change-password', validate({ body: changePasswordSchema }), controller.changePassword);

  return router;
}
