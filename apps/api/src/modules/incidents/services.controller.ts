import type { CreateServiceInput, ServiceListQuery, UpdateServiceInput } from '@im/shared';
import type { Request, RequestHandler } from 'express';
import { unauthenticated } from '../../common/errors';
import type { ServicesService } from './services.service';

export interface ServicesController {
  list: RequestHandler;
  create: RequestHandler;
  update: RequestHandler;
  archive: RequestHandler;
  restore: RequestHandler;
}

function actorOf(req: Request): Express.AuthUser {
  if (!req.user) throw unauthenticated();
  return req.user;
}

const idOf = (req: Request): string => (req.validated?.params as { id: string }).id;

/** Parses input, calls one service, shapes the HTTP response (CONTEXT.md section 3.1). */
export function createServicesController(servicesService: ServicesService): ServicesController {
  return {
    async list(req, res) {
      res.json(await servicesService.list(req.validated?.query as ServiceListQuery));
    },

    async create(req, res) {
      const service = await servicesService.create(actorOf(req), req.validated?.body as CreateServiceInput);
      res.status(201).json(service);
    },

    async update(req, res) {
      res.json(
        await servicesService.update(actorOf(req), idOf(req), req.validated?.body as UpdateServiceInput),
      );
    },

    async archive(req, res) {
      res.json(await servicesService.archive(actorOf(req), idOf(req)));
    },

    async restore(req, res) {
      res.json(await servicesService.restore(actorOf(req), idOf(req)));
    },
  };
}
