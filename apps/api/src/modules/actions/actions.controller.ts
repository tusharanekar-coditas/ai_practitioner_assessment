import type {
  ActionItemQuery,
  ChangeActionStatusInput,
  CreateActionItemInput,
  MyActionItemQuery,
  UpdateActionItemInput,
} from '@im/shared';
import type { RequestHandler } from 'express';
import type { ActionService } from './actions.service';

export interface ActionsController {
  listForIncident: RequestHandler;
  create: RequestHandler;
  get: RequestHandler;
  update: RequestHandler;
  changeStatus: RequestHandler;
  listMine: RequestHandler;
}

/**
 * Parses validated input, calls one `actionService` function, shapes the HTTP response (CONTEXT.md section 3.1).
 * The caller always comes from `req.user`, never from the body.
 */
export function createActionsController(service: ActionService): ActionsController {
  return {
    async listForIncident(req, res) {
      const { incidentId } = req.validated?.params as { incidentId: string };
      res.json(await service.listForIncident(req.user!, incidentId, req.validated?.query as ActionItemQuery));
    },
    async create(req, res) {
      const { incidentId } = req.validated?.params as { incidentId: string };
      const body = req.validated?.body as CreateActionItemInput;
      res.status(201).json(await service.create(req.user!, incidentId, body));
    },
    async get(req, res) {
      const { id } = req.validated?.params as { id: string };
      res.json(await service.get(req.user!, id));
    },
    async update(req, res) {
      const { id } = req.validated?.params as { id: string };
      const body = req.validated?.body as UpdateActionItemInput;
      res.json(await service.update(req.user!, id, body));
    },
    async changeStatus(req, res) {
      const { id } = req.validated?.params as { id: string };
      const body = req.validated?.body as ChangeActionStatusInput;
      res.json(await service.changeStatus(req.user!, id, body));
    },
    async listMine(req, res) {
      res.json(await service.listMine(req.user!, req.validated?.query as MyActionItemQuery));
    },
  };
}
