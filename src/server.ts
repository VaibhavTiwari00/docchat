import { randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler, type Express } from 'express';
import { pinoHttp } from 'pino-http';
import { AppError } from './lib/errors.js';
import { documentsRouter } from './routes/documents.js';
import { healthRouter } from './routes/health.js';
import type { IngestDeps } from './services/ingest.service.js';

export interface AppDeps extends IngestDeps {
  maxUploadMb: number;
}

// Express recognises an error handler by its four parameters.
const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const known = err instanceof AppError;
  if (!known || err.status >= 500) req.log.error({ err }, 'request failed');

  // Unknown errors get a generic message. Details and stack stay in the logs.
  res.status(known ? err.status : 500).json({
    error: {
      code: known ? err.code : 'INTERNAL_ERROR',
      message: known ? err.message : 'Something went wrong',
    },
  });
};

/** Builds the app without listening, so tests can call it in memory. */
export function createApp(deps: AppDeps): Express {
  const { db, logger } = deps;
  const app = express();
  app.disable('x-powered-by');

  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
    }),
  );

  app.use(healthRouter(db));
  app.use(documentsRouter(deps, deps.maxUploadMb));

  app.use(() => {
    throw new AppError(404, 'NOT_FOUND', 'Route not found');
  });
  app.use(errorHandler);

  return app;
}
