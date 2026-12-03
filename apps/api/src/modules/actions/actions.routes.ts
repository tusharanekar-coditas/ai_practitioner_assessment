import {
  actionItemParamsSchema,
  actionItemQuerySchema,
  changeActionStatusSchema,
  createActionItemSchema,
  incidentActionsParamsSchema,
  myActionItemQuerySchema,
  updateActionItemSchema,
} from '@im/shared';
import type { RequestHandler, Router } from 'express';
import { Router as createRouter } from 'express';
import { validate } from '../../common/validate';
import type { ActionsController } from './actions.controller';

/**
 * Action routes, mounted at the `/api/v1` root. Auth is attached per route, so unknown paths still get the JSON 404.
 * Check order (CONTEXT.md section 10 C1, AC-R20): 401 -> 400 (Zod, before any DB call) -> the service does
 * 404 -> 403 -> 400 INVALID_OWNER -> 409.
 */
export function createActionsRouter(controller: ActionsController, requireAuth: RequestHandler): Router {
  const router = createRouter();

  router.get(
    '/incidents/:incidentId/action-items',
    requireAuth,
    validate({ params: incidentActionsParamsSchema, query: actionItemQuerySchema }),
    controller.listForIncident,
  );
  router.post(
    '/incidents/:incidentId/action-items',
    requireAuth,
    validate({ params: incidentActionsParamsSchema, body: createActionItemSchema }),
    controller.create,
  );
  router.get('/action-items/:id', requireAuth, validate({ params: actionItemParamsSchema }), controller.get);
  router.patch(
    '/action-items/:id',
    requireAuth,
    validate({ params: actionItemParamsSchema, body: updateActionItemSchema }),
    controller.update,
  );
  router.post(
    '/action-items/:id/status',
    requireAuth,
    validate({ params: actionItemParamsSchema, body: changeActionStatusSchema }),
    controller.changeStatus,
  );
  router.get(
    '/me/action-items',
    requireAuth,
    validate({ query: myActionItemQuerySchema }),
    controller.listMine,
  );

  return router;
}
