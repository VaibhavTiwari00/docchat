import { config } from './config.js';
import { createDb } from './lib/db.js';
import { createLogger } from './lib/logger.js';
import { createApp } from './server.js';

const logger = createLogger(config.LOG_LEVEL);
const db = createDb(config.DATABASE_URL, (err) => logger.error({ err }, 'idle db client error'));

const server = createApp({ db, logger }).listen(config.PORT, (err?: Error) => {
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
