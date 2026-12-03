import { declareIncidentSchema } from '@im/shared';
import type { RequestHandler, Router } from 'express';
import { Router as createRouter } from 'express';
import { validate } from '../../common/validate';
import type { IncidentsController } from './incidents.controller';

/**
 * `/incidents/*`. Check order follows CONTEXT.md section 10 C1: 401 (requireAuth) -> 400 (validate) -> 404 / 403 / 409
 * (service). Later tasks add routes; `GET /incidents/stats` must be registered before `GET /incidents/:ref`.
 */
export function createIncidentsRouter(controller: IncidentsController, requireAuth: RequestHandler): Router {
  const router = createRouter();

  router.use(requireAuth);

  router.post('/', validate({ body: declareIncidentSchema }), controller.declare);

  return router;
}
