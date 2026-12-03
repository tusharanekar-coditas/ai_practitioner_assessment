import type { DeclareIncidentInput } from '@im/shared';
import type { Request, RequestHandler } from 'express';
import { unauthenticated } from '../../common/errors';
import type { IncidentService } from './incidents.service';

export interface IncidentsController {
  declare: RequestHandler;
}

function actorOf(req: Request): Express.AuthUser {
  if (!req.user) throw unauthenticated();
  return req.user;
}

/** Parses input, calls one service, shapes the HTTP response (CONTEXT.md section 3.1). */
export function createIncidentsController(incidentService: IncidentService): IncidentsController {
  return {
    async declare(req, res) {
      const detail = await incidentService.declare(actorOf(req), req.validated?.body as DeclareIncidentInput);
      res.status(201).json(detail);
    },
  };
}
