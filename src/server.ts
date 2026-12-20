import { randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler, type Express } from 'express';
import { pinoHttp } from 'pino-http';
import type { Db } from './lib/db.js';
import { AppError } from './lib/errors.js';
import type { Logger } from './lib/logger.js';
import { healthRouter } from './routes/health.js';

export interface AppDeps {
  db: Db;
  logger: Logger;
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
export function createApp({ db, logger }: AppDeps): Express {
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

  app.use(() => {
    throw new AppError(404, 'NOT_FOUND', 'Route not found');
  });
  app.use(errorHandler);

  return app;
}
