import type { Db, Queryable } from '../lib/db.js';
import { AppError } from '../lib/errors.js';
import type { ChatMessage } from '../prompts/answer.js';
import type { Source } from './sources.js';

export interface HistoryLimits {
  /** How many of the newest messages to keep; 0 means no history. */
  maxMessages: number;
  /** Upper limit for the whole history, in estimated tokens. */
  maxTokens: number;
}

/** A long earlier answer is cut to this length: the gist is enough to resolve a follow-up. */
export const MAX_ASSISTANT_CHARS = 1000;

export interface StoredMessage {
  role: 'user' | 'assistant';
  content: string;
  /** Only on assistant messages. */
  sources?: Source[];
  createdAt: string;
}

export interface ConversationView {
  conversationId: string;
  messages: StoredMessage[];
}

const notFound = () =>
  new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found for this document');

/**
 * Tokens are the pieces a model reads; for English text one token is about four
 * characters. A real tokenizer differs per model, and this estimate is only used for a
 * budget, so a rough count is enough. Scripts like Devanagari need more tokens per
 * character, which is one more reason to keep the budget well below the model's limit.
 */
export const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

export async function createConversation(db: Queryable, documentId: string): Promise<string> {
  const [row] = await db.query<{ id: string }>(
    'INSERT INTO conversations (document_id) VALUES ($1) RETURNING id',
    [documentId],
  );
  return row!.id;
}

/** A conversation id is only valid with the document it was made for; anything else is 404. */
export async function assertConversation(
  db: Queryable,
  documentId: string,
  conversationId: string,
): Promise<void> {
  const rows = await db.query('SELECT 1 FROM conversations WHERE id = $1 AND document_id = $2', [
    conversationId,
    documentId,
  ]);
  if (rows.length === 0) throw notFound();
}

/**
 * Keeps the history small and useful: only the newest messages, each earlier answer cut
 * to a maximum length, and never more than the token budget. It walks from the newest
 * message back, so the messages that are dropped are always the oldest ones. A history
 * never starts with an answer, because an answer without its question would mislead.
 */
export function trimHistory(messages: ChatMessage[], limits: HistoryLimits): ChatMessage[] {
  if (limits.maxMessages <= 0) return [];
  const recent = messages
    .slice(-limits.maxMessages)
    .map((message) =>
      message.role === 'assistant' && message.content.length > MAX_ASSISTANT_CHARS
        ? { ...message, content: `${message.content.slice(0, MAX_ASSISTANT_CHARS - 1).trimEnd()}…` }
        : message,
    );

  const kept: ChatMessage[] = [];
  let tokens = 0;
  for (const message of recent.toReversed()) {
    tokens += estimateTokens(message.content);
    if (tokens > limits.maxTokens) break;
    kept.unshift(message);
  }
  while (kept[0]?.role === 'assistant') kept.shift();
  return kept;
}

/** The newest messages of a conversation, oldest first, trimmed to the limits. */
export async function loadHistory(
  db: Queryable,
  conversationId: string,
  limits: HistoryLimits,
): Promise<ChatMessage[]> {
  if (limits.maxMessages <= 0) return [];
  const rows = await db.query<ChatMessage>(
    `SELECT role, content FROM messages WHERE conversation_id = $1 ORDER BY id DESC LIMIT $2`,
    [conversationId, limits.maxMessages],
  );
  return trimHistory(rows.reverse(), limits);
}

/**
 * Saves a finished question and answer together, in one transaction: a failed or stopped
 * answer saves nothing, so the history always alternates question, answer. Locking the
 * conversation row makes two parallel requests save one pair after the other.
 */
export async function saveExchange(
  db: Db,
  conversationId: string,
  question: string,
  answer: string,
  sources: Source[],
): Promise<void> {
  await db.transaction(async (tx) => {
    const rows = await tx.query('SELECT 1 FROM conversations WHERE id = $1 FOR UPDATE', [
      conversationId,
    ]);
    if (rows.length === 0) throw notFound();
    await tx.query(
      `INSERT INTO messages (conversation_id, role, content) VALUES ($1, 'user', $2)`,
      [conversationId, question],
    );
    // pg would send a JavaScript array as a Postgres array, so the JSON goes as text.
    await tx.query(
      `INSERT INTO messages (conversation_id, role, content, sources)
       VALUES ($1, 'assistant', $2, $3::jsonb)`,
      [conversationId, answer, JSON.stringify(sources)],
    );
  });
}

export async function getConversation(
  db: Queryable,
  documentId: string,
  conversationId: string,
): Promise<ConversationView> {
  await assertConversation(db, documentId, conversationId);
  const rows = await db.query<{
    role: 'user' | 'assistant';
    content: string;
    sources: Source[] | null;
    created_at: Date;
  }>(
    'SELECT role, content, sources, created_at FROM messages WHERE conversation_id = $1 ORDER BY id',
    [conversationId],
  );
  return {
    conversationId,
    messages: rows.map(({ role, content, sources, created_at }) => ({
      role,
      content,
      ...(role === 'assistant' ? { sources: sources ?? [] } : {}),
      createdAt: created_at.toISOString(),
    })),
  };
}
