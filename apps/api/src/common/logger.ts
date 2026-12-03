import { randomUUID } from 'node:crypto';
import type { DestinationStream, Logger, LoggerOptions as PinoOptions } from 'pino';
import { pino } from 'pino';
import type { HttpLogger } from 'pino-http';
import { pinoHttp } from 'pino-http';

/** Keys that must never reach a log line (auth spec section 10, CONTEXT.md section 6.7). */
const SECRET_KEYS = [
  'password',
  'currentPassword',
  'newPassword',
  'temporaryPassword',
  'passwordHash',
  'cookie',
];

export const REDACT_PATHS = [
  ...SECRET_KEYS.flatMap((k) => [k, `*.${k}`, `*.*.${k}`]),
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  'headers.cookie',
  'headers["set-cookie"]',
];

export interface LoggerOptions {
  level?: string;
  /** Output stream. Tests pass a capturing stream. */
  stream?: DestinationStream;
}

/** Structured JSON logger (pino) with secret redaction. */
export function createLogger(options: LoggerOptions = {}): Logger {
  const config: PinoOptions = {
    level: options.level ?? process.env.LOG_LEVEL ?? 'info',
    redact: { paths: REDACT_PATHS, censor: '[Redacted]' },
  };
  return options.stream ? pino(config, options.stream) : pino(config);
}

/** Request logging: request ID from `X-Request-Id` or a new UUID, echoed on the response and added to every log line. */
export function createHttpLogger(logger: Logger): HttpLogger {
  return pinoHttp({
    logger,
    genReqId: (req, res) => {
      const header = req.headers['x-request-id'];
      const id =
        typeof header === 'string' && header.length > 0 && header.length <= 128 ? header : randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    // Only method, path and status: no headers, no bodies, so cookies and passwords can't leak.
    serializers: {
      req: (req: { id: unknown; method: string; url: string }) => ({
        id: req.id,
        method: req.method,
        url: req.url.split('?')[0],
      }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
  });
}
