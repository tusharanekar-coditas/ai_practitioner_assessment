import type {
  AddParticipantInput,
  ChangeParticipantRoleInput,
  HandoffCommanderInput,
  JoinParticipantInput,
  PaginationQuery,
} from '@im/shared';
import type { RequestHandler } from 'express';
import type { PeopleService } from './people.service';

export interface PeopleController {
  list: RequestHandler;
  join: RequestHandler;
  leaveSelf: RequestHandler;
  add: RequestHandler;
  changeRole: RequestHandler;
  removeOrLeave: RequestHandler;
  handoff: RequestHandler;
}

interface Params {
  incidentId: string;
  userId?: string;
}

/**
 * Parses validated input, calls one `peopleService` function, shapes the HTTP response (CONTEXT.md section 3.1).
 * The self routes (`/participants/me`) and the `:userId` routes with the caller's own id take the user from
 * `req.user`, never from the body (spec section 10, P10).
 */
export function createPeopleController(service: PeopleService): PeopleController {
  const params = (req: Express.Request) => req.validated?.params as Params;

  return {
    async list(req, res) {
      res.json(await service.list(params(req).incidentId, req.validated?.query as PaginationQuery));
    },

    async join(req, res) {
      const { role } = req.validated?.body as JoinParticipantInput;
      res.status(201).json(await service.join(req.user!, params(req).incidentId, role));
    },

    async leaveSelf(req, res) {
      await service.leave(req.user!, params(req).incidentId);
      res.status(204).end();
    },

    async add(req, res) {
      res
        .status(201)
        .json(
          await service.add(req.user!, params(req).incidentId, req.validated?.body as AddParticipantInput),
        );
    },

    async changeRole(req, res) {
      const { incidentId, userId } = params(req);
      const { role } = req.validated?.body as ChangeParticipantRoleInput;
      res.json(await service.changeRole(req.user!, incidentId, userId!, role));
    },

    async removeOrLeave(req, res) {
      const { incidentId, userId } = params(req);
      if (userId === req.user!.id) await service.leave(req.user!, incidentId);
      else await service.remove(req.user!, incidentId, userId!);
      res.status(204).end();
    },

    async handoff(req, res) {
      res.json(
        await service.handoff(
          req.user!,
          params(req).incidentId,
          req.validated?.body as HandoffCommanderInput,
        ),
      );
    },
  };
}
