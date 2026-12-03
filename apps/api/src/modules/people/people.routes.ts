import {
  addParticipantSchema,
  changeParticipantRoleSchema,
  handoffCommanderSchema,
  joinParticipantSchema,
  paginationQuerySchema,
  participantParamsSchema,
} from '@im/shared';
import type { RequestHandler, Router } from 'express';
import { Router as createRouter } from 'express';
import { validate } from '../../common/validate';
import type { PeopleController } from './people.controller';

/**
 * People routes, mounted at the `/api/v1` root. Auth is attached per route, so unknown paths still get the JSON 404.
 * Check order (CONTEXT.md section 10 C1): 401 -> 400 -> the service does 404 -> 403 -> 409.
 * The `me` routes come before `:userId`; `:userId` must be a UUID, so `me` can never match it.
 */
export function createPeopleRouter(controller: PeopleController, requireAuth: RequestHandler): Router {
  const router = createRouter();
  const params = validate({ params: participantParamsSchema });
  const base = '/incidents/:incidentId';

  router.get(
    `${base}/participants`,
    requireAuth,
    validate({ params: participantParamsSchema, query: paginationQuerySchema }),
    controller.list,
  );
  router.post(
    `${base}/participants/me`,
    requireAuth,
    validate({ params: participantParamsSchema, body: joinParticipantSchema }),
    controller.join,
  );
  router.delete(`${base}/participants/me`, requireAuth, params, controller.leaveSelf);
  router.post(
    `${base}/participants`,
    requireAuth,
    validate({ params: participantParamsSchema, body: addParticipantSchema }),
    controller.add,
  );
  router.patch(
    `${base}/participants/:userId`,
    requireAuth,
    validate({ params: participantParamsSchema, body: changeParticipantRoleSchema }),
    controller.changeRole,
  );
  router.delete(`${base}/participants/:userId`, requireAuth, params, controller.removeOrLeave);
  router.post(
    `${base}/commander`,
    requireAuth,
    validate({ params: participantParamsSchema, body: handoffCommanderSchema }),
    controller.handoff,
  );

  return router;
}
