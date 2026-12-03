import type { PrismaClient } from '@prisma/client';
import cors from 'cors';
import type { Express, Router } from 'express';
import express from 'express';
import type { Logger } from 'pino';
import './common/express-types';
import type { Clock } from './common/clock';
import { systemClock } from './common/clock';
import type { TransactionRunner } from './common/db';
import { createTransactionRunner } from './common/db';
import { createErrorHandler, notFoundHandler } from './common/error-handler';
import { EventBus } from './common/event-bus';
import { createHttpLogger, createLogger } from './common/logger';
import type { Config } from './config';
import type { SessionService } from './modules/auth/session.service';
import { createSessionService } from './modules/auth/session.service';
import { PrismaSessionStore, createSessionMiddleware } from './modules/auth/session.store';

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

/** The wired services. `server.ts` and tests use them next to the Express app. */
export interface AppServices {
  clock: Clock;
  logger: Logger;
  eventBus: EventBus;
  transactions: TransactionRunner;
  sessionStore: PrismaSessionStore;
  sessionService: SessionService;
}

export const API_PREFIX = '/api/v1';

/** Builds the services from their dependencies (no HTTP). Later modules add their services here. */
export function createServices(deps: AppDeps): AppServices {
  const { prisma, config } = deps;
  const clock = deps.clock ?? systemClock;
  const logger = deps.logger ?? createLogger({ level: config.nodeEnv === 'test' ? 'silent' : 'info' });
  const eventBus =
    deps.eventBus ?? new EventBus((err, event) => logger.error({ err, event }, 'Event listener failed'));
  const transactions = createTransactionRunner(prisma, eventBus);
  const sessionStore = new PrismaSessionStore(prisma, clock);
  const sessionService = createSessionService(prisma, sessionStore);
  return { clock, logger, eventBus, transactions, sessionStore, sessionService };
}

/**
 * Builds the Express app from its dependencies. Does not listen (see `server.ts`).
 *
 * Middleware order: request log -> CORS -> JSON body -> session -> public routes -> module routers (each
 * attaches its own auth middleware) -> JSON 404 -> error handler.
 */
export function createApp(deps: AppDeps, services: AppServices = createServices(deps)): Express {
  const { prisma, config } = deps;
  const { logger } = services;

  const app = express();
  app.disable('x-powered-by');
  // Behind a TLS-terminating proxy in production, so `Secure` cookies work (`X-Forwarded-Proto`).
  if (config.nodeEnv === 'production') app.set('trust proxy', 1);

  app.use(createHttpLogger(logger));
  app.use(cors({ origin: config.webOrigin, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(createSessionMiddleware(config, services.sessionStore));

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
