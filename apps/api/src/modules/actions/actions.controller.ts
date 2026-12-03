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
export function createActionsController(_service: ActionService): ActionsController {
  return {
    listForIncident: notBuilt,
    create: notBuilt,
    get: notBuilt,
    update: notBuilt,
    changeStatus: notBuilt,
    listMine: notBuilt,
  };
}
