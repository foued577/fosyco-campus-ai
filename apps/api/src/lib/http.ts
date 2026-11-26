import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { ZodError, type ZodType } from 'zod';
import { HttpError, badRequest } from './errors.js';
import { logger } from './logger.js';

export const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res, next).catch(next); };

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) throw badRequest('validation_error', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  return r.data;
}

const PG_FORBIDDEN = new Set(['42501']);
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.code, details: err.details });
  }
  if (err instanceof ZodError) return res.status(400).json({ error: 'validation_error' });
  const pg = err as { code?: string; message?: string };
  if (pg?.code && PG_FORBIDDEN.has(pg.code)) return res.status(403).json({ error: 'forbidden' });
  if (pg?.code === '23505') return res.status(409).json({ error: 'already_exists' });
  if (pg?.code === '22P02') return res.status(400).json({ error: 'invalid_id' });
  if (pg?.code === 'P0001') return res.status(400).json({ error: pg.message });
  if ((err as { type?: string })?.type === 'entity.too.large') return res.status(413).json({ error: 'payload_too_large' });
  logger.error({ err, path: req.path }, 'unhandled error');
  res.status(500).json({ error: 'internal_error' });
}
