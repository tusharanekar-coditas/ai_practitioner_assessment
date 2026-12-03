import type { DeclareIncidentInput, IncidentListQuery } from '@im/shared';
import type { Request, RequestHandler } from 'express';
import { unauthenticated } from '../../common/errors';
import type { IncidentService } from './incidents.service';

export interface IncidentsController {
  declare: RequestHandler;
  get: RequestHandler;
  list: RequestHandler;
  stats: RequestHandler;
}

function actorOf(req: Request): Express.AuthUser {
  if (!req.user) throw unauthenticated();
  return req.user;
}

/** Parses input, calls one service, shapes the HTTP response (CONTEXT.md section 3.1). */
export function createIncidentsController(incidentService: IncidentService): IncidentsController {
  return {
    async stats(_req, res) {
      res.json(await incidentService.stats());
    },

    async list(req, res) {
      res.json(await incidentService.list(req.validated?.query as IncidentListQuery));
    },

    async get(req, res) {
      const { ref } = req.validated?.params as { ref: string };
      res.json(await incidentService.getDetail(actorOf(req), ref));
    },

    async declare(req, res) {
      const detail = await incidentService.declare(actorOf(req), req.validated?.body as DeclareIncidentInput);
      res.status(201).json(detail);
    },
  };
}
