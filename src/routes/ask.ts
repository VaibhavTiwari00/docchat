import { Router } from 'express';
import { askController } from '../controllers/ask.controller.js';
import type { AskDeps } from '../services/ask.service.js';

export function askRouter(deps: AskDeps): Router {
  const router = Router();
  router.post('/documents/:id/ask', askController(deps));
  return router;
}
