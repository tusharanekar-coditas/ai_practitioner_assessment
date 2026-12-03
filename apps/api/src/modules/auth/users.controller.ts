import type { CreateUserInput, ResetPasswordInput, UpdateUserInput, UserListQuery } from '@im/shared';
import type { Request, RequestHandler } from 'express';
import { unauthenticated } from '../../common/errors';
import type { UserService } from './users.service';

export interface UsersController {
  list: RequestHandler;
  get: RequestHandler;
  create: RequestHandler;
  update: RequestHandler;
  deactivate: RequestHandler;
  reactivate: RequestHandler;
  resetPassword: RequestHandler;
}

function actorOf(req: Request): Express.AuthUser {
  if (!req.user) throw unauthenticated();
  return req.user;
}

const idOf = (req: Request): string => (req.validated?.params as { id: string }).id;

/** Parses input, calls one service, shapes the HTTP response (CONTEXT.md section 3.1). */
export function createUsersController(userService: UserService): UsersController {
  return {
    async list(req, res) {
      res.json(await userService.list(actorOf(req), req.validated?.query as UserListQuery));
    },

    async get(req, res) {
      res.json(await userService.getById(actorOf(req), idOf(req)));
    },

    async create(req, res) {
      const user = await userService.create(actorOf(req), req.validated?.body as CreateUserInput);
      res.status(201).json(user);
    },

    async update(req, res) {
      res.json(await userService.update(actorOf(req), idOf(req), req.validated?.body as UpdateUserInput));
    },

    async deactivate(req, res) {
      res.json(await userService.deactivate(actorOf(req), idOf(req)));
    },

    async reactivate(req, res) {
      res.json(await userService.reactivate(actorOf(req), idOf(req)));
    },

    async resetPassword(req, res) {
      const { temporaryPassword } = req.validated?.body as ResetPasswordInput;
      await userService.resetPassword(actorOf(req), idOf(req), temporaryPassword);
      res.status(204).end();
    },
  };
}
