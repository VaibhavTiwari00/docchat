import { Router } from 'express';
import { getConversationController } from '../controllers/conversations.controller.js';
import type { Db } from '../lib/db.js';

export function conversationsRouter(db: Db): Router {
  const router = Router();
  router.get('/documents/:id/conversations/:conversationId', getConversationController(db));
  return router;
}
