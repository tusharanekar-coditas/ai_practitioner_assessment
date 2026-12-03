import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { createApp, createServices } from './app';
import { createPrismaClient } from './common/db';
import { createLogger } from './common/logger';
import { ConfigError, loadConfig } from './config';

// Repo-root .env for local runs. In Docker the variables come from the environment and the file may not exist.
loadDotenv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

const SESSION_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

function main(): void {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }

  const logger = createLogger();
  const prisma = createPrismaClient(config.databaseUrl);
  const deps = { prisma, config, logger };
  const services = createServices(deps);
  const app = createApp(deps, services);

  // Hourly cleanup of expired sessions (plan section 4.4). `unref` so it never keeps the process alive.
  const cleanup = setInterval(() => {
    services.sessionService
      .deleteExpired()
      .then((count) => {
        if (count > 0) logger.info({ count }, 'Deleted expired sessions');
      })
      .catch((err: unknown) => logger.error({ err }, 'Session cleanup failed'));
  }, SESSION_CLEANUP_INTERVAL_MS);
  cleanup.unref();

  const server = app.listen(config.port, () => {
    logger.info({ port: config.port, env: config.nodeEnv }, 'API listening');
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    clearInterval(cleanup);
    server.close(() => {
      void prisma.$disconnect().finally(() => process.exit(0));
    });
    // Do not hang forever on open keep-alive connections.
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main();
