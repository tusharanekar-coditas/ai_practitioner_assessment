import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';

export interface ValidationSchemas {
  body?: ZodTypeAny;
  params?: ZodTypeAny;
  query?: ZodTypeAny;
}

/**
 * Validates request parts with shared Zod schemas (CONTEXT.md section 6.4). Parsed values land on `req.validated`
 * (Express 5 makes `req.query` read-only). A failure becomes `400 VALIDATION_ERROR` through the error handler.
 */
export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req, _res, next) => {
    try {
      const validated: NonNullable<Express.Request['validated']> = {};
      if (schemas.body) validated.body = schemas.body.parse(req.body ?? {});
      if (schemas.params) validated.params = schemas.params.parse(req.params);
      if (schemas.query) validated.query = schemas.query.parse(req.query);
      req.validated = validated;
      next();
    } catch (err) {
      next(err);
    }
  };
}
