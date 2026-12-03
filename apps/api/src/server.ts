import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { systemClock } from './common/clock';
import { createPrismaClient } from './common/db';
import { EventBus } from './common/event-bus';
import { createLogger } from './common/logger';
import { ConfigError, loadConfig } from './config';

// Repo-root .env for local runs. In Docker the variables come from the environment and the file may not exist.
loadDotenv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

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
  const eventBus = new EventBus((err, event) => logger.error({ err, event }, 'Event listener failed'));
  const app = createApp({ prisma, config, clock: systemClock, logger, eventBus });

  const server = app.listen(config.port, () => {
    logger.info({ port: config.port, env: config.nodeEnv }, 'API listening');
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Shutting down');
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
