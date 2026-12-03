import type { PrismaClient } from '@prisma/client';
import cors from 'cors';
import type { Express, RequestHandler, Router } from 'express';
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
import { createAuthController } from './modules/auth/auth.controller';
import { createAuthRouter } from './modules/auth/auth.routes';
import type { AuthService } from './modules/auth/auth.service';
import { createAuthService } from './modules/auth/auth.service';
import type { LoginThrottle } from './modules/auth/login-throttle';
import { createLoginThrottle } from './modules/auth/login-throttle';
import { createOriginCheck } from './modules/auth/middleware/origin-check';
import { requireAdmin } from './modules/auth/middleware/require-admin';
import { createRequireAuth } from './modules/auth/middleware/require-auth';
import type { PasswordHasher } from './modules/auth/password';
import { defaultPasswordHasher } from './modules/auth/password';
import type { CommanderCheck } from './modules/auth/ports/commander-check';
import type { SessionService } from './modules/auth/session.service';
import { createSessionService } from './modules/auth/session.service';
import { PrismaSessionStore, createSessionMiddleware } from './modules/auth/session.store';
import { createUsersController } from './modules/auth/users.controller';
import { createUsersRouter } from './modules/auth/users.routes';
import type { UserService } from './modules/auth/users.service';
import { createUserService } from './modules/auth/users.service';
import { createIncidentsController } from './modules/incidents/incidents.controller';
import { createIncidentsRouter } from './modules/incidents/incidents.routes';
import type { IncidentService } from './modules/incidents/incidents.service';
import { createIncidentService } from './modules/incidents/incidents.service';
import { createServicesController } from './modules/incidents/services.controller';
import { createServicesRouter } from './modules/incidents/services.routes';
import type { ServicesService } from './modules/incidents/services.service';
import { createServicesService } from './modules/incidents/services.service';
import type { ActionService } from './modules/actions';
import { createActionService, createActionsController, createActionsRouter } from './modules/actions';
import type { ParticipantService, PeopleService } from './modules/people';
import {
  createParticipantService,
  createPeopleController,
  createPeopleRouter,
  createPeopleService,
} from './modules/people';
import type { PostmortemGate, TimelineService } from './modules/timeline-postmortem';
import { createTimelineService, postmortemGate as stubPostmortemGate } from './modules/timeline-postmortem';
import { createTimelineController } from './modules/timeline-postmortem/timeline.controller';
import { createTimelineRouter } from './modules/timeline-postmortem/timeline.routes';

/** Everything `createApp` needs. Tests build the app with a test database and fakes (plan section 3.3). */
export interface AppDeps {
  prisma: PrismaClient;
  config: Config;
  clock?: Clock;
  logger?: Logger;
  eventBus?: EventBus;
  /** Password hashing. Tests inject a spy to check `dummyVerify` is used. */
  passwords?: PasswordHasher;
  /** Open incidents a user commands (AU-R15). Default: the real `participantService.listOpenIncidentsCommandedBy`. Tests pass a stub. */
  commanderCheck?: CommanderCheck;
  /** Close gate (PM-5). Default: the early stub from `timeline-postmortem`. Tests pass a spy. */
  postmortemGate?: PostmortemGate;
  /** Extension hook: mounts extra routes on the `/api/v1` router. Used by tests; modules add routers here. */
  extraRoutes?: (api: Router, services: AppServices) => void;
}

/** The wired services. `server.ts` and tests use them next to the Express app. */
export interface AppServices {
  clock: Clock;
  logger: Logger;
  eventBus: EventBus;
  transactions: TransactionRunner;
  sessionStore: PrismaSessionStore;
  sessionService: SessionService;
  throttle: LoginThrottle;
  authService: AuthService;
  userService: UserService;
  /** `incidents`: ports for other modules and the incident flows. */
  incidentService: IncidentService;
  /** `incidents`: the service catalog. */
  servicesService: ServicesService;
  /** `people` (early part): roles, commanders. */
  participantService: ParticipantService;
  /** `people`: the list and write flows behind the participants and commander endpoints. */
  peopleService: PeopleService;
  /** `actions`: the action flows behind the `/action-items` endpoints and the ports for `timeline-postmortem`. */
  actionService: ActionService;
  /** `timeline-postmortem` (early part): `record(tx, input)` and `list`. */
  timelineService: TimelineService;
  postmortemGate: PostmortemGate;
  /** Middleware for module routers: 401 without a session, AU-R6 gate, sets `req.user`. */
  requireAuth: RequestHandler;
  /** Middleware for module routers: 403 unless the user is an Admin. Use after `requireAuth`. */
  requireAdmin: RequestHandler;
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
  const passwords = deps.passwords ?? defaultPasswordHasher;
  const throttle = createLoginThrottle({ prisma, clock, transactions });
  const authService = createAuthService({ prisma, clock, throttle, passwords, sessionService, transactions });
  // `userService` needs the commander check and `participantService` needs `userService`: the real check looks the
  // participant service up lazily, so neither is built before the other (AU-R15, spec section 13 item 3).
  const late: { participants?: ParticipantService } = {};
  const commanderCheck: CommanderCheck = deps.commanderCheck ?? {
    listOpenIncidentsCommandedBy: (userId, opts) => {
      if (!late.participants) throw new Error('participantService is not built yet');
      return late.participants.listOpenIncidentsCommandedBy(userId, opts);
    },
  };
  const userService = createUserService({
    prisma,
    clock,
    logger,
    transactions,
    passwords,
    sessionService,
    commanderCheck,
  });
  const participantService = createParticipantService({ prisma, userService });
  late.participants = participantService;
  const timelineService = createTimelineService({ prisma, clock, userService });
  const servicesService = createServicesService({ prisma, clock, logger });
  const postmortemGate = deps.postmortemGate ?? stubPostmortemGate;
  const incidentService = createIncidentService({
    prisma,
    clock,
    logger,
    transactions,
    userService,
    participantService,
    timelineService,
    servicesService,
    postmortemGate,
  });
  const peopleService = createPeopleService({
    prisma,
    clock,
    logger,
    transactions,
    incidentService,
    userService,
    timelineService,
    participantService,
  });
  const actionService = createActionService({
    prisma,
    clock,
    logger,
    transactions,
    incidentService,
    userService,
    timelineService,
    participantService,
  });
  const requireAuth = createRequireAuth(prisma);
  return {
    clock,
    logger,
    eventBus,
    transactions,
    sessionStore,
    sessionService,
    throttle,
    authService,
    userService,
    incidentService,
    servicesService,
    participantService,
    peopleService,
    actionService,
    timelineService,
    postmortemGate,
    requireAuth,
    requireAdmin,
  };
}

/**
 * Builds the Express app from its dependencies. Does not listen (see `server.ts`).
 *
 * Middleware order: request log -> CORS -> JSON body -> session -> origin check -> public routes -> module
 * routers (each attaches `requireAuth` itself, so unknown routes still get a JSON 404) -> JSON 404 -> error handler.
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
  app.use(createOriginCheck(config.webOrigin));

  const api = express.Router();

  api.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', db: 'up' });
    } catch {
      res.status(503).json({ status: 'error', db: 'down' });
    }
  });

  api.use(
    '/auth',
    createAuthRouter(createAuthController(services.authService, config), services.requireAuth),
  );

  api.use(
    '/users',
    createUsersRouter(
      createUsersController(services.userService),
      services.requireAuth,
      services.requireAdmin,
    ),
  );

  api.use(
    '/incidents',
    createIncidentsRouter(createIncidentsController(services.incidentService), services.requireAuth),
  );

  api.use(
    createTimelineRouter(
      createTimelineController(services.timelineService, services.incidentService),
      services.requireAuth,
    ),
  );

  api.use(createPeopleRouter(createPeopleController(services.peopleService), services.requireAuth));

  api.use(createActionsRouter(createActionsController(services.actionService), services.requireAuth));

  api.use(
    '/services',
    createServicesRouter(createServicesController(services.servicesService), services.requireAuth),
  );

  deps.extraRoutes?.(api, services);

  app.use(API_PREFIX, api);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
