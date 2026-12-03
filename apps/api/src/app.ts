import cors from 'cors';
import type { Express, Router } from 'express';
import express from 'express';
import type { Logger } from 'pino';
import type { PrismaClient } from '@prisma/client';
import type { Clock } from './common/clock';
import type { Config } from './config';
import './common/express-types';
import { createErrorHandler, notFoundHandler } from './common/error-handler';
import type { EventBus } from './common/event-bus';
import { createHttpLogger, createLogger } from './common/logger';

/** Everything `createApp` needs. Tests build the app with a test database and fakes (plan section 3.3). */
export interface AppDeps {
  prisma: PrismaClient;
  config: Config;
  clock?: Clock;
  logger?: Logger;
  eventBus?: EventBus;
  /** Extension hook: mounts extra routes on the `/api/v1` router. Used by tests; modules add routers here. */
  extraRoutes?: (api: Router) => void;
}

export const API_PREFIX = '/api/v1';

/**
 * Builds the Express app from its dependencies. Does not listen (see `server.ts`).
 *
 * Middleware order: request log -> CORS -> JSON body -> public routes -> module routers (each attaches its own
 * auth middleware) -> JSON 404 -> error handler.
 */
export function createApp(deps: AppDeps): Express {
  const { prisma, config } = deps;
  const logger = deps.logger ?? createLogger({ level: config.nodeEnv === 'test' ? 'silent' : 'info' });

  const app = express();
  app.disable('x-powered-by');

  app.use(createHttpLogger(logger));
  app.use(cors({ origin: config.webOrigin, credentials: true }));
  app.use(express.json({ limit: '100kb' }));

  const api = express.Router();

  api.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', db: 'up' });
    } catch {
      res.status(503).json({ status: 'error', db: 'down' });
    }
  });

  deps.extraRoutes?.(api);

  app.use(API_PREFIX, api);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
