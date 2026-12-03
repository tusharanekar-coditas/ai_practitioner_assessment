import {
  changeSeveritySchema,
  changeStatusSchema,
  declareIncidentSchema,
  incidentIdParamSchema,
  incidentListQuerySchema,
  incidentRefParamSchema,
  replaceServicesSchema,
  updateIncidentSchema,
} from '@im/shared';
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

  router.get('/', validate({ query: incidentListQuerySchema }), controller.list);
  router.post('/', validate({ body: declareIncidentSchema }), controller.declare);
  // Registered before `/:ref`, or `stats` would be read as a ref (plan section 5.4).
  router.get('/stats', controller.stats);
  router.post(
    '/:id/severity',
    validate({ params: incidentIdParamSchema, body: changeSeveritySchema }),
    controller.changeSeverity,
  );
  router.post(
    '/:id/status',
    validate({ params: incidentIdParamSchema, body: changeStatusSchema }),
    controller.changeStatus,
  );
  router.put(
    '/:id/services',
    validate({ params: incidentIdParamSchema, body: replaceServicesSchema }),
    controller.replaceServices,
  );
  router.patch(
    '/:id',
    validate({ params: incidentIdParamSchema, body: updateIncidentSchema }),
    controller.updateDetails,
  );
  router.get('/:ref', validate({ params: incidentRefParamSchema }), controller.get);

  return router;
}
