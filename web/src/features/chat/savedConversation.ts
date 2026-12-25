import { z } from 'zod';
import { loadSession, saveSession } from '../../lib/storage';

const KEY = 'docchat.conversation';

const savedConversationSchema = z.object({
  documentId: z.string().min(1),
  conversationId: z.string().min(1),
});

/**
 * The conversation this tab had open for the document, so a refresh can bring it back.
 * It is saved with its document's id: a conversation never follows the tab to another one.
 */
export function loadSavedConversation(documentId: string): string | undefined {
  const saved = loadSession(KEY, savedConversationSchema);
  return saved?.documentId === documentId ? saved.conversationId : undefined;
}

/** Remembers the document's conversation; undefined forgets it. */
export const saveConversation = (documentId: string, conversationId: string | undefined) =>
  saveSession(KEY, conversationId ? { documentId, conversationId } : undefined);

export const forgetConversation = () => saveSession(KEY, undefined);
