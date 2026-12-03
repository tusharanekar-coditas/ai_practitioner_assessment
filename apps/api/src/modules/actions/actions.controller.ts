import type { ChangeActionStatusInput, CreateActionItemInput, UpdateActionItemInput } from '@im/shared';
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

/** `501` for a route whose task is not built yet (tasks T-2.4 to T-2.7 replace these one by one). */
const notBuilt: RequestHandler = (_req, res) => {
  res.status(501).json({ error: { code: 'NOT_IMPLEMENTED', message: 'Not built yet', details: {} } });
};

/**
 * Parses validated input, calls one `actionService` function, shapes the HTTP response (CONTEXT.md section 3.1).
 * The caller always comes from `req.user`, never from the body.
 */
export function createActionsController(service: ActionService): ActionsController {
  return {
    listForIncident: notBuilt,
    async create(req, res) {
      const { incidentId } = req.validated?.params as { incidentId: string };
      const body = req.validated?.body as CreateActionItemInput;
      res.status(201).json(await service.create(req.user!, incidentId, body));
    },
    get: notBuilt,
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
    listMine: notBuilt,
  };
}
