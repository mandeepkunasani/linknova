import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny, z } from 'zod';

/** Validates and replaces req.body / parses req.query into res.locals.query. */
export const body =
  <T extends ZodTypeAny>(schema: T) =>
  (req: Request, _res: Response, next: NextFunction) => {
    req.body = schema.parse(req.body ?? {});
    next();
  };

export const parseQuery = <T extends ZodTypeAny>(schema: T, req: Request): z.infer<T> => schema.parse(req.query);
