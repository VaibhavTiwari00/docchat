import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type ErrorRequestHandler, type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { EmbeddingsError } from './lib/embeddings.js';
import { AppError } from './lib/errors.js';
import { LlmError } from './lib/llm.js';
import { askRouter } from './routes/ask.js';
import { conversationsRouter } from './routes/conversations.js';
import { documentsRouter } from './routes/documents.js';
import { healthRouter } from './routes/health.js';
import type { AskDeps } from './services/ask.service.js';
import type { IngestDeps } from './services/ingest.service.js';

export interface AppDeps extends IngestDeps, AskDeps {
  maxUploadMb: number;
  rateLimitPerMin: number;
  corsOrigins: string[];
  /** Number of proxies in front of the app; 0 when clients connect directly. */
  trustProxy?: number;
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
  // Behind a proxy (Render, a load balancer) every request comes from the proxy's IP, so
  // the rate limit would be shared by all users. The proxy puts the real client IP in the
  // X-Forwarded-For header; "trust proxy" tells Express how many proxies to trust in it.
  // Trusting more proxies than there really are lets clients fake their IP, so this is
  // 0 unless the app is known to run behind one.
  app.set('trust proxy', deps.trustProxy ?? 0);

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

  // helmet sets security headers, e.g. telling browsers not to guess content types.
  app.use(helmet());
  // CORS: browsers only let pages from these origins read our responses.
  app.use(cors({ origin: deps.corsOrigins }));
  // The frontend: public/index.html and public/app.js. The path is resolved from this
  // file, so it works from src/ in development and from dist/ in production.
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  // Health stays outside the rate limit so monitoring never gets blocked.
  app.use(healthRouter(db));

  // Rate limiting: each IP gets a fixed number of requests per minute. Every question costs
  // paid API calls, so without this one script could use up the whole quota. The counter
  // lives in memory, which is fine for one server; several servers would need a shared
  // store such as Redis.
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: deps.rateLimitPerMin,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      // Status polling only reads one row and calls no paid API; the frontend polls every
      // second while a document is processed, which would use up the limit by itself.
      skip: (req) => req.method === 'GET' && /^\/documents\/[^/]+$/.test(req.path),
      handler: (_req, res) => {
        res.status(429).json({
          error: { code: 'RATE_LIMITED', message: 'Too many requests, try again in a minute' },
        });
      },
    }),
  );

  app.use(express.json({ limit: '10kb' }));
  app.use(documentsRouter(deps, deps.maxUploadMb));
  app.use(askRouter(deps));
  app.use(conversationsRouter(db));

  app.use(() => {
    throw new AppError(404, 'NOT_FOUND', 'Route not found');
  });
  app.use(errorHandler);

  return app;
}
