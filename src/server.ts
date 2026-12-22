import { randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler, type Express } from 'express';
import { pinoHttp } from 'pino-http';
import { EmbeddingsError } from './lib/embeddings.js';
import { AppError } from './lib/errors.js';
import { LlmError } from './lib/llm.js';
import { askRouter } from './routes/ask.js';
import { documentsRouter } from './routes/documents.js';
import { healthRouter } from './routes/health.js';
import type { AskDeps } from './services/ask.service.js';
import type { IngestDeps } from './services/ingest.service.js';

export interface AppDeps extends IngestDeps, AskDeps {
  maxUploadMb: number;
}

// Express recognises an error handler by its four parameters.
const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const error = toAppError(err);
  if (error.status >= 500) req.log.error({ err }, 'request failed');
  res.status(error.status).json({ error: { code: error.code, message: error.message } });
};

/** Turns any error into one that is safe to show. Details and stack stay in the logs. */
function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof EmbeddingsError || err instanceof LlmError) {
    return new AppError(502, 'PROVIDER_ERROR', 'An AI provider failed, please try again later');
  }
  // express.json() marks errors caused by the request (bad JSON, too large) with expose.
  if (err instanceof Error && 'expose' in err && err.expose && 'status' in err) {
    const status = Number(err.status);
    if (status === 413) return new AppError(413, 'BODY_TOO_LARGE', 'Request body is too large');
    return new AppError(400, 'INVALID_BODY', 'Request body is not valid JSON');
  }
  return new AppError(500, 'INTERNAL_ERROR', 'Something went wrong');
}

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

  app.use(express.json({ limit: '10kb' }));
  app.use(healthRouter(db));
  app.use(documentsRouter(deps, deps.maxUploadMb));
  app.use(askRouter(deps));

  app.use(() => {
    throw new AppError(404, 'NOT_FOUND', 'Route not found');
  });
  app.use(errorHandler);

  return app;
}
