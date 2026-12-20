import { pino, type Logger } from 'pino';

export type { Logger };

/** Structured logging: each line is a JSON object, so tools can filter by field. */
export function createLogger(level: string): Logger {
  return pino({
    level,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-api-key"]',
        'ANTHROPIC_API_KEY',
        'EMBEDDING_API_KEY',
        'DATABASE_URL',
        '*.ANTHROPIC_API_KEY',
        '*.EMBEDDING_API_KEY',
        '*.DATABASE_URL',
      ],
      censor: '[REDACTED]',
    },
  });
}
