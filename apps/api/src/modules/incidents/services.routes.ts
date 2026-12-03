import {
  createServiceSchema,
  serviceIdParamSchema,
  serviceListQuerySchema,
  updateServiceSchema,
} from '@im/shared';
import type { RequestHandler, Router } from 'express';
import { Router as createRouter } from 'express';
import { validate } from '../../common/validate';
import type { ServicesController } from './services.controller';

/**
 * `/services/*`. Check order follows CONTEXT.md section 10 C1: 401 (requireAuth) -> 400 (validate) -> 404 and 403
 * (service: the target is loaded before the Admin check). There is deliberately no DELETE route (OQ-5).
 */
export function createServicesRouter(controller: ServicesController, requireAuth: RequestHandler): Router {
  const router = createRouter();
  const idParams = validate({ params: serviceIdParamSchema });

  router.use(requireAuth);

  router.get('/', validate({ query: serviceListQuerySchema }), controller.list);
  router.post('/', validate({ body: createServiceSchema }), controller.create);
  router.patch(
    '/:id',
    validate({ params: serviceIdParamSchema, body: updateServiceSchema }),
    controller.update,
  );
  router.post('/:id/archive', idParams, controller.archive);
  router.post('/:id/restore', idParams, controller.restore);

  return router;
}
