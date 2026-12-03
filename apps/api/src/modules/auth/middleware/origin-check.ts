import type { RequestHandler } from 'express';
import { forbidden } from '../../../common/errors';

const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * CSRF defence on top of `SameSite=Lax` (plan decision P3): a state-changing request that carries an `Origin`
 * header must come from `WEB_ORIGIN`. Requests without `Origin` (curl, Supertest, server-to-server) pass,
 * because browsers always send `Origin` on cross-site POSTs.
 */
export function createOriginCheck(webOrigin: string): RequestHandler {
  return (req, _res, next) => {
    const origin = req.headers.origin;
    if (STATE_CHANGING.has(req.method) && origin !== undefined && origin !== webOrigin) {
      return next(forbidden('Request origin is not allowed'));
    }
    next();
  };
}
