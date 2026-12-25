import { config } from './config.js';
import { createDb } from './lib/db.js';
import { createEmbeddings } from './lib/embeddings.js';
import { createGeminiClient } from './lib/llm.js';
import { createLogger } from './lib/logger.js';
import { createApp } from './server.js';

const logger = createLogger(config.LOG_LEVEL);
const db = createDb(config.DATABASE_URL, (err) => logger.error({ err }, 'idle db client error'));

const embeddings = createEmbeddings({
  provider: config.EMBEDDING_PROVIDER,
  apiKey: config.EMBEDDING_API_KEY,
  model: config.EMBEDDING_MODEL,
  dimensions: config.EMBEDDING_DIM,
});

const llm = createGeminiClient({ apiKey: config.LLM_API_KEY, model: config.LLM_MODEL });
// Rewriting a follow-up is a small task for a cheap model. It gets one retry and a short
// timeout: when it fails, the search simply uses the original question.
const rewriteLlm = createGeminiClient({
  apiKey: config.LLM_API_KEY,
  model: config.REWRITE_MODEL,
  timeoutMs: 8000,
  maxRetries: 1,
});

const app = createApp({
  db,
  logger,
  embeddings,
  llm,
  rewriteLlm,
  historyMessages: config.HISTORY_MESSAGES,
  historyMaxTokens: config.HISTORY_MAX_TOKENS,
  agentMaxSteps: config.AGENT_MAX_STEPS,
  defaultMode: config.DEFAULT_ASK_MODE,
  topK: config.TOP_K,
  minSimilarity: config.MIN_SIMILARITY,
  chunkSize: config.CHUNK_SIZE,
  chunkOverlap: config.CHUNK_OVERLAP,
  maxChunks: config.MAX_CHUNKS_PER_DOC,
  maxUploadMb: config.MAX_UPLOAD_MB,
  rateLimitPerMin: config.RATE_LIMIT_PER_MIN,
  corsOrigins: config.CORS_ORIGINS,
  trustProxy: config.TRUST_PROXY,
});

const server = app.listen(config.PORT, (err?: Error) => {
  if (err) {
    logger.fatal({ err }, 'could not start server');
    process.exit(1);
  }
  logger.info({ port: config.PORT }, 'server listening');
});

/** Graceful shutdown: stop taking requests, finish open ones, then close the database. */
let stopping = false;
function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutting down');
  setTimeout(() => process.exit(1), 10_000).unref();

  server.close(() => {
    db.close().then(
      () => process.exit(0),
      (err: unknown) => {
        logger.error({ err }, 'could not close database');
        process.exit(1);
      },
    );
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
