import type { RequestHandler } from 'express';
import type { z } from 'zod';

export function validate(schemas: { body?: z.ZodType; params?: z.ZodType; query?: z.ZodType }): RequestHandler {
  return (req, _res, next) => {
    try {
      // Express 5 nao permite reatribuir req.query; apenas validamos e guardamos payload tipado.
      if (schemas.body) req.body = schemas.body.parse(req.body);
      if (schemas.params) schemas.params.parse(req.params);
      if (schemas.query) schemas.query.parse(req.query);
      next();
    } catch (error) { next(error); }
  };
}
