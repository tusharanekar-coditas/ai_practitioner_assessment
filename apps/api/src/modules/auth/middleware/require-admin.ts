import type { RequestHandler } from 'express';
import { forbidden, unauthenticated } from '../../../common/errors';

/** `403 FORBIDDEN` unless the logged-in user is an Admin. Use after `requireAuth`. */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(unauthenticated());
  if (req.user.appRole !== 'ADMIN') return next(forbidden('Only Admins can do this'));
  next();
};
