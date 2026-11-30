import type { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export const metricsState = {
  startedAt: new Date().toISOString(),
  requestsTotal: 0,
  errorsTotal: 0,
  statusCounts: {} as Record<string, number>,
};

export function requestContext(req: Request, res: Response, next: NextFunction) {
  const reqId = (req.headers['x-request-id'] as string) || uuidv4();
  res.locals.requestId = reqId;
  res.setHeader('x-request-id', reqId);

  const start = Date.now();
  metricsState.requestsTotal += 1;

  res.on('finish', () => {
    const durationMs = Date.now() - start;
    const key = String(res.statusCode);
    metricsState.statusCounts[key] = (metricsState.statusCounts[key] || 0) + 1;
    if (res.statusCode >= 500) metricsState.errorsTotal += 1;
    logger.info('http_request', {
      requestId: reqId,
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      durationMs,
    });
  });

  next();
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const requestId = res.locals.requestId || null;

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
      requestId,
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request payload',
        details: err.errors.map((e) => ({ path: e.path.join('.'), message: e.message })),
      },
      requestId,
    });
  }

  // Handle PostgreSQL constraint errors safely without leaking internals
  const pgErr = err as { code?: string; detail?: string; constraint?: string };
  if (pgErr?.code === '23505') {
    return res.status(409).json({
      success: false,
      error: {
        code: 'DUPLICATE_CONFLICT',
        message: 'A record with this unique identifier or idempotency key already exists.',
      },
      requestId,
    });
  }
  if (pgErr?.code === '23514') {
    return res.status(409).json({
      success: false,
      error: {
        code: 'CONSTRAINT_VIOLATION',
        message: 'Operation violates domain integrity constraints (e.g., negative or over-reserved stock).',
      },
      requestId,
    });
  }

  logger.error('unhandled_error', {
    requestId,
    path: req.originalUrl,
    error: err instanceof Error ? err.message : String(err),
  });

  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred. Please reference the requestId.',
    },
    requestId,
  });
}
