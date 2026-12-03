import { ErrorCode } from '@im/shared';

/**
 * Error that maps to an HTTP response through the central error handler (CONTEXT.md section 6.4).
 * `headers` are copied to the response (e.g. `Retry-After`).
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {},
    public readonly headers: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'AppError';
  }
}

type Details = Record<string, unknown>;

/** 400. Default code is `VALIDATION_ERROR`; pass a module code (e.g. `INVALID_CURRENT_PASSWORD`) otherwise. */
export const badRequest = (message: string, details?: Details, code: string = ErrorCode.VALIDATION_ERROR) =>
  new AppError(400, code, message, details);

/** 401 `UNAUTHENTICATED`. */
export const unauthenticated = (message = 'Authentication required') =>
  new AppError(401, ErrorCode.UNAUTHENTICATED, message);

/** 403. Default code is `FORBIDDEN`; pass e.g. `PASSWORD_CHANGE_REQUIRED` otherwise. */
export const forbidden = (
  message = 'You are not allowed to do this',
  code: string = ErrorCode.FORBIDDEN,
  details?: Details,
) => new AppError(403, code, message, details);

/** 404 `NOT_FOUND`. */
export const notFound = (message = 'Not found', details?: Details) =>
  new AppError(404, ErrorCode.NOT_FOUND, message, details);

/** 409 business-rule error with a module-specific code (e.g. `INVALID_TRANSITION`, `LAST_ADMIN`). */
export const conflict = (code: string, message: string, details?: Details) =>
  new AppError(409, code, message, details);

/** 429 with a `Retry-After` header (whole seconds). Default code is `TOO_MANY_ATTEMPTS`. */
export const tooManyRequests = (
  retryAfterSeconds: number,
  message = 'Too many attempts. Try again later.',
  code: string = ErrorCode.TOO_MANY_ATTEMPTS,
) => {
  const seconds = Math.max(1, Math.ceil(retryAfterSeconds));
  return new AppError(429, code, message, { retryAfterSeconds: seconds }, { 'Retry-After': String(seconds) });
};
