import type {
  ChangeSeverityInput,
  ChangeStatusInput,
  DeclareIncidentInput,
  IncidentListQuery,
  ReplaceServicesInput,
  UpdateIncidentInput,
} from '@im/shared';
import type { Request, RequestHandler } from 'express';
import { unauthenticated } from '../../common/errors';
import type { IncidentService } from './incidents.service';

export interface IncidentsController {
  declare: RequestHandler;
  get: RequestHandler;
  list: RequestHandler;
  stats: RequestHandler;
  changeSeverity: RequestHandler;
  changeStatus: RequestHandler;
  replaceServices: RequestHandler;
  updateDetails: RequestHandler;
}

function actorOf(req: Request): Express.AuthUser {
  if (!req.user) throw unauthenticated();
  return req.user;
}

/** Parses input, calls one service, shapes the HTTP response (CONTEXT.md section 3.1). */
export function createIncidentsController(incidentService: IncidentService): IncidentsController {
  return {
    async changeSeverity(req, res) {
      const { id } = req.validated?.params as { id: string };
      const input = req.validated?.body as ChangeSeverityInput;
      res.json(await incidentService.changeSeverity(actorOf(req), id, input));
    },

    async changeStatus(req, res) {
      const { id } = req.validated?.params as { id: string };
      const input = req.validated?.body as ChangeStatusInput;
      res.json(await incidentService.changeStatus(actorOf(req), id, input));
    },

    async replaceServices(req, res) {
      const { id } = req.validated?.params as { id: string };
      const input = req.validated?.body as ReplaceServicesInput;
      res.json(await incidentService.replaceServices(actorOf(req), id, input));
    },

    async updateDetails(req, res) {
      const { id } = req.validated?.params as { id: string };
      const input = req.validated?.body as UpdateIncidentInput;
      res.json(await incidentService.updateDetails(actorOf(req), id, input));
    },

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
