import {
  createUserSchema,
  resetPasswordSchema,
  updateUserSchema,
  userIdParamSchema,
  userListQuerySchema,
} from '@im/shared';
import type { RequestHandler, Router } from 'express';
import { Router as createRouter } from 'express';
import { validate } from '../../common/validate';
import type { UsersController } from './users.controller';

/**
 * `/users/*`. Check order follows CONTEXT.md section 10 C1: 401 (requireAuth) -> 400 (validate) -> 404 and 403
 * (service: the target is loaded before the Admin check) -> 409. `POST /users` has no target, so it uses
 * `requireAdmin` right after validation.
 */
export function createUsersRouter(
  controller: UsersController,
  requireAuth: RequestHandler,
  requireAdmin: RequestHandler,
): Router {
  const router = createRouter();
  const idParams = validate({ params: userIdParamSchema });

  router.use(requireAuth);

  router.get('/', validate({ query: userListQuerySchema }), controller.list);
  router.get('/:id', idParams, controller.get);
  router.post('/', validate({ body: createUserSchema }), requireAdmin, controller.create);
  router.patch('/:id', validate({ params: userIdParamSchema, body: updateUserSchema }), controller.update);
  router.post('/:id/deactivate', idParams, controller.deactivate);
  router.post('/:id/reactivate', idParams, controller.reactivate);
  router.post(
    '/:id/reset-password',
    validate({ params: userIdParamSchema, body: resetPasswordSchema }),
    controller.resetPassword,
  );

  return router;
}
