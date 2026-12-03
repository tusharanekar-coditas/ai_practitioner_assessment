import type { PrismaClient } from '@prisma/client';
import type { Router } from 'express';
import type { Logger } from 'pino';
import { Writable } from 'node:stream';
import type { AppServices } from '../../src/app';
import { createApp, createServices } from '../../src/app';
import type { Clock } from '../../src/common/clock';
import { EventBus } from '../../src/common/event-bus';
import { createLogger } from '../../src/common/logger';
import type { Config } from '../../src/config';
import type { PasswordHasher } from '../../src/modules/auth/password';
import type { CommanderCheck } from '../../src/modules/auth/ports/commander-check';
import type { PostmortemGate } from '../../src/modules/timeline-postmortem';
import { loadConfig } from '../../src/config';
import { testPrisma } from './db';
import { testDatabaseUrl } from './env';

export interface FakeClock extends Clock {
  /** Moves time forward. */
  advance(ms: number): void;
  set(date: Date): void;
}

/** Clock that starts at real "now" and only moves when told to (no waiting in tests). */
export function createFakeClock(start: Date = new Date()): FakeClock {
  let now = start.getTime();
  const clock = (() => new Date(now)) as FakeClock;
  clock.advance = (ms) => {
    now += ms;
  };
  clock.set = (date) => {
    now = date.getTime();
  };
  return clock;
}

export interface CapturedLogs {
  lines: string[];
  /** Parsed JSON log records. */
  records(): Record<string, unknown>[];
  text(): string;
}

export function createCapturingLogger(): { logger: Logger; logs: CapturedLogs } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(...chunk.toString().split('\n').filter(Boolean));
      cb();
    },
  });
  const logs: CapturedLogs = {
    lines,
    records: () => lines.map((l) => JSON.parse(l) as Record<string, unknown>),
    text: () => lines.join('\n'),
  };
  return { logger: createLogger({ level: 'info', stream }), logs };
}

export interface TestAppOptions {
  config?: Partial<Config>;
  clock?: FakeClock;
  eventBus?: EventBus;
  passwords?: PasswordHasher;
  /** Default: the real `participantService.listOpenIncidentsCommandedBy` (AU-R15). Pass a stub to fake it. */
  commanderCheck?: CommanderCheck;
  /** Default: the early close-gate stub. Pass a spy to test other results. */
  postmortemGate?: PostmortemGate;
  extraRoutes?: (api: Router, services: AppServices) => void;
}

export function testConfig(overrides: Partial<Config> = {}): Config {
  const base = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: testDatabaseUrl(),
    TEST_DATABASE_URL: testDatabaseUrl(),
    SESSION_SECRET: 'test-session-secret-test-session-secret',
    WEB_ORIGIN: 'http://localhost:5173',
  });
  return { ...base, ...overrides };
}

/** Builds the real app against the test database, with a fake clock and captured logs. */
export function createTestApp(options: TestAppOptions = {}) {
  const prisma: PrismaClient = testPrisma();
  const config = testConfig(options.config);
  const clock = options.clock ?? createFakeClock();
  const eventBus = options.eventBus ?? new EventBus();
  const { logger, logs } = createCapturingLogger();
  const deps = {
    prisma,
    config,
    clock,
    logger,
    eventBus,
    passwords: options.passwords,
    commanderCheck: options.commanderCheck,
    postmortemGate: options.postmortemGate,
    extraRoutes: options.extraRoutes,
  };
  const services = createServices(deps);
  const app = createApp(deps, services);
  return { app, services, prisma, config, clock, eventBus, logger, logs };
}

export type TestApp = ReturnType<typeof createTestApp>;
