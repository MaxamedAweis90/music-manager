import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';

export interface ValidationSchemas {
  params?: ZodType;
  query?: ZodType;
  body?: ZodType;
}

export interface ValidatedRequestData {
  params?: unknown;
  query?: unknown;
  body?: unknown;
}

declare module 'express-serve-static-core' {
  interface Request {
    validated?: ValidatedRequestData;
  }
}

/**
 * Parses `params`, `query`, and `body` with the given Zod schemas and attaches
 * the parsed results to `req.validated`. Invalid input is forwarded as a
 * ZodError to the central error handler (400 VALIDATION_ERROR envelope).
 */
export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req, _res, next) => {
    try {
      const validated: ValidatedRequestData = {};
      if (schemas.params) validated.params = schemas.params.parse(req.params);
      if (schemas.query) validated.query = schemas.query.parse(req.query);
      if (schemas.body) validated.body = schemas.body.parse(req.body);
      req.validated = validated;
      next();
    } catch (err) {
      next(err);
    }
  };
}
