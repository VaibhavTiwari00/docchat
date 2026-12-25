import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { Db } from '../lib/db.js';
import { AppError } from '../lib/errors.js';
import { getConversation } from '../services/conversation.service.js';

const paramsSchema = z.object({ id: z.uuid(), conversationId: z.uuid() });

/** The stored messages of one conversation, oldest first, so a client can show it again. */
export function getConversationController(db: Db): RequestHandler {
  return async (req, res) => {
    const params = paramsSchema.safeParse(req.params);
    if (!params.success) {
      throw new AppError(400, 'INVALID_ID', 'Document and conversation ids must be UUIDs');
    }
    res.json(await getConversation(db, params.data.id, params.data.conversationId));
  };
}
