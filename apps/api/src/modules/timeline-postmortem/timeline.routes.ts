import { timelineIncidentParamSchema, timelineQuerySchema } from '@im/shared';
import type { RequestHandler, Router } from 'express';
import { Router as createRouter } from 'express';
import { validate } from '../../common/validate';
import type { TimelineController } from './timeline.controller';

/**
 * Timeline routes, mounted at the `/api/v1` root. Auth is attached per route (not with `router.use`), so unknown
 * paths still get the JSON 404 without a session. Check order (CONTEXT.md section 10 C1): 401 -> 400 -> 404.
 */
export function createTimelineRouter(controller: TimelineController, requireAuth: RequestHandler): Router {
  const router = createRouter();

  router.get(
    '/incidents/:id/timeline',
    requireAuth,
    validate({ params: timelineIncidentParamSchema, query: timelineQuerySchema }),
    controller.list,
  );

  return router;
}
