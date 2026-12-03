import type { ErrorBody } from '@im/shared';
import { ErrorCode } from '@im/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { AppError, notFound } from './errors';

function body(code: string, message: string, details: Record<string, unknown> = {}): ErrorBody {
  return { error: { code, message, details } };
}

/** Turns a ZodError into `details.issues: [{ path, message }]`, one entry per bad field. */
export function zodDetails(err: ZodError): Record<string, unknown> {
  return { issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
}

/** JSON 404 for any unmatched route. */
export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(notFound('Route not found'));
};

/**
 * Central error handler (CONTEXT.md section 6.7): `AppError` and `ZodError` become the standard error body;
 * anything else is logged with its stack and returned as a generic `500 INTERNAL_ERROR`.
 */
export function createErrorHandler(fallbackLogger: Logger): ErrorRequestHandler {
  return (err, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof AppError) {
      for (const [name, value] of Object.entries(err.headers)) res.setHeader(name, value);
      res.status(err.status).json(body(err.code, err.message, err.details));
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json(body(ErrorCode.VALIDATION_ERROR, 'Validation failed', zodDetails(err)));
      return;
    }
    // body-parser errors carry a `type` string.
    const parserType: unknown = (err as { type?: unknown } | null)?.type;
    if (parserType === 'entity.parse.failed') {
      res.status(400).json(body(ErrorCode.VALIDATION_ERROR, 'Request body is not valid JSON'));
      return;
    }
    if (parserType === 'entity.too.large') {
      res.status(413).json(body('PAYLOAD_TOO_LARGE', 'Request body is too large'));
      return;
    }
    const log = req.log ?? fallbackLogger;
    log.error({ err }, 'Unhandled error');
    res.status(500).json(body(ErrorCode.INTERNAL_ERROR, 'Internal server error'));
  };
}
