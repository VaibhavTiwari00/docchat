import { readdir, readFile } from 'node:fs/promises';
import { config } from '../src/config.js';
import { createDb, type Db } from '../src/lib/db.js';
import { createLogger } from '../src/lib/logger.js';

const migrationsDir = new URL('../migrations/', import.meta.url);
const logger = createLogger(config.LOG_LEVEL);

/**
 * Migrations are numbered SQL files that build the schema step by step.
 * schema_migrations remembers which files have run, so each runs only once.
 * Never edit a migration that has been applied: add a new file instead.
 */
async function applyPendingMigrations(db: Db): Promise<number> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  const rows = await db.query<{ name: string }>('SELECT name FROM schema_migrations');
  const applied = new Set(rows.map((row) => row.name));
  const files = (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort();
  const pending = files.filter((name) => !applied.has(name));

  for (const name of pending) {
    const sql = await readFile(new URL(name, migrationsDir), 'utf8');
    // One transaction per file: if any statement fails, none of the file is kept.
    await db.transaction(async (tx) => {
      await tx.query(sql);
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    });
    logger.info({ migration: name }, 'applied migration');
  }
  return pending.length;
}

const db = createDb(config.DATABASE_URL, (err) => logger.error({ err }, 'idle db client error'));
try {
  const count = await applyPendingMigrations(db);
  logger.info({ count }, 'migrations complete');
} catch (err) {
  logger.error({ err }, 'migration failed');
  process.exitCode = 1;
} finally {
  await db.close();
}
