import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
  }
}

export const notFound: RequestHandler = (_req, _res, next) => {
  next(new HttpError(404, 'NOT_FOUND', 'Endpoint not found'));
};

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(400).json({ error: 'VALIDATION_ERROR', requestId: req.requestId, details: error.flatten() });
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.code, message: error.message, requestId: req.requestId });
    return;
  }
  console.error(JSON.stringify({ requestId: req.requestId, message: error instanceof Error ? error.message : 'Unknown error' }));
  res.status(500).json({ error: 'INTERNAL_ERROR', message: 'An unexpected error occurred', requestId: req.requestId });
};

export function asyncHandler(handler: RequestHandler): RequestHandler {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
