import { pingDb, type Db } from '../lib/db.js';
import { AppError } from '../lib/errors.js';

export interface HealthStatus {
  status: 'ok';
  db: 'up';
}

export async function checkHealth(db: Db): Promise<HealthStatus> {
  try {
    await pingDb(db);
  } catch (cause) {
    throw new AppError(503, 'DB_UNAVAILABLE', 'Database is not reachable', { cause });
  }
  return { status: 'ok', db: 'up' };
}
