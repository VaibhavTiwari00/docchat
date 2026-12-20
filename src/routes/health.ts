import { Router } from 'express';
import { healthController } from '../controllers/health.controller.js';
import type { Db } from '../lib/db.js';

export function healthRouter(db: Db): Router {
  const router = Router();
  router.get('/health', healthController(db));
  return router;
}
