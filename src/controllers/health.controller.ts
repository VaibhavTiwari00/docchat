import type { RequestHandler } from 'express';
import type { Db } from '../lib/db.js';
import { checkHealth } from '../services/health.service.js';

export function healthController(db: Db): RequestHandler {
  return async (_req, res) => {
    res.json(await checkHealth(db));
  };
}
