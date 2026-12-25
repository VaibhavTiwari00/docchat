import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDb } from '../src/lib/db.js';
import type { EmbeddingsClient } from '../src/lib/embeddings.js';
import type { LlmClient } from '../src/lib/llm.js';
import { createLogger } from '../src/lib/logger.js';
import { HISTORY_RULE, type ChatMessage } from '../src/prompts/answer.js';
import { createApp } from '../src/server.js';
import { MAX_ASSISTANT_CHARS, trimHistory } from '../src/services/conversation.service.js';
import { parseSse, recordingLlm, TEST_DATABASE_URL, vectorWith } from './helpers/fakes.js';

// Uses the Docker database. Embeddings and both models are fakes, so no paid API is called.
const db = createDb(TEST_DATABASE_URL, () => {});

const HOTEL =
  'Hotel stays are capped at Rs 4,500 per night in metro cities and Rs 3,000 elsewhere.';
const MEALS = 'While travelling, you receive a daily meal allowance of Rs 900.';
const REWRITE = 'What is the hotel cap per night in other cities?';

async function newDocument(): Promise<string> {
  const [doc] = await db.query<{ id: string }>(
    `INSERT INTO documents (filename, mime_type, status, page_count)
     VALUES ('handbook.pdf', 'application/pdf', 'ready', 6) RETURNING id`,
  );
  const chunks: [number, string, number][] = [
    [5, HOTEL, 0.9],
    [6, MEALS, 0.6],
  ];
  for (const [i, [page, content, similarity]] of chunks.entries()) {
    await db.query(
      `INSERT INTO chunks (document_id, chunk_index, page_number, content, embedding)
       VALUES ($1, $2, $3, $4, $5)`,
      [doc!.id, i, page, content, JSON.stringify(vectorWith(similarity))],
    );
  }
  return doc!.id;
}

function appWith(deps: { llm: LlmClient; rewriteLlm?: LlmClient; embeddings?: EmbeddingsClient }) {
  return createApp({
    db,
    logger: createLogger('silent'),
    embeddings: deps.embeddings ?? { embed: async (texts) => texts.map(() => vectorWith(1)) },
    llm: deps.llm,
    rewriteLlm: deps.rewriteLlm,
    topK: 5,
    minSimilarity: 0.5,
    chunkSize: 800,
    chunkOverlap: 120,
    maxChunks: 2000,
    maxUploadMb: 1,
    rateLimitPerMin: 1000,
    corsOrigins: [],
  });
}

const ask = (app: ReturnType<typeof appWith>, documentId: string, body: object) =>
  request(app).post(`/documents/${documentId}/ask`).send(body);

const ids: string[] = [];
let documentId = '';
let otherDocumentId = '';

beforeAll(async () => {
  documentId = await newDocument();
  otherDocumentId = await newDocument();
  ids.push(documentId, otherDocumentId);
});

afterAll(async () => {
  // Deleting the documents deletes their conversations and messages too (cascade).
  await db.query('DELETE FROM documents WHERE id = ANY($1)', [ids]);
  await db.close();
});

describe('conversations', () => {
  it('starts a conversation, sends meta first and saves both messages with sources', async () => {
    const answer = recordingLlm('Rs 4,500 per night [1].');
    const rewrite = recordingLlm(REWRITE);
    const app = appWith({ llm: answer.llm, rewriteLlm: rewrite.llm });

    const res = await ask(app, documentId, { question: 'What is the hotel cap in metro cities?' });

    const events = parseSse(res.text);
    expect(events.map((e) => e.event)).toEqual(['meta', 'sources', 'token', 'token', 'done']);
    expect(events[0]!.data).toEqual({
      conversationId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      rewrittenQuestion: null,
    });
    // A first question has no history, so the rewrite model is never called.
    expect(rewrite.prompts).toHaveLength(0);

    const { conversationId } = events[0]!.data;
    const stored = await request(app).get(
      `/documents/${documentId}/conversations/${conversationId}`,
    );
    expect(stored.status).toBe(200);
    expect(stored.body).toEqual({
      conversationId,
      messages: [
        {
          role: 'user',
          content: 'What is the hotel cap in metro cities?',
          createdAt: expect.any(String),
        },
        {
          role: 'assistant',
          content: 'Rs 4,500 per night [1].',
          sources: events[1]!.data,
          createdAt: expect.any(String),
        },
      ],
    });
  });

  it('searches with the rewritten follow-up but answers the original one, with the history', async () => {
    const answer = recordingLlm('Rs 4,500 per night [1].');
    const rewrite = recordingLlm(REWRITE);
    const embed = vi.fn(async (texts: string[]) => texts.map(() => vectorWith(1)));
    const app = appWith({ llm: answer.llm, rewriteLlm: rewrite.llm, embeddings: { embed } });

    const first = parseSse((await ask(app, documentId, { question: 'Metro hotel cap?' })).text);
    const conversationId = first[0]!.data.conversationId;
    const second = parseSse(
      (await ask(app, documentId, { question: 'And in other cities?', conversationId })).text,
    );

    expect(second[0]!.data).toEqual({ conversationId, rewrittenQuestion: REWRITE });
    // The search used the standalone question...
    expect(embed).toHaveBeenLastCalledWith([REWRITE], 'query');
    // ...the rewrite model saw the conversation...
    expect(rewrite.prompts[0]!.messages[0]!.content).toContain('User: Metro hotel cap?');
    // ...and the answer model got the history as earlier messages and the user's own words.
    const prompt = answer.prompts.at(-1)!;
    expect(prompt.messages.slice(0, 2)).toEqual([
      { role: 'user', content: 'Metro hotel cap?' },
      { role: 'assistant', content: 'Rs 4,500 per night.' },
    ]);
    expect(prompt.messages[2]!.content.trimEnd().endsWith('Question: And in other cities?')).toBe(
      true,
    );
    expect(prompt.system).toContain(HISTORY_RULE);

    const stored = await request(app).get(
      `/documents/${documentId}/conversations/${conversationId}`,
    );
    expect(stored.body.messages.map((m: { role: string }) => m.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
  });

  it('answers a first question with the exact Part 3 prompt: no history rule', async () => {
    const answer = recordingLlm('Rs 4,500 per night [1].');
    await ask(appWith({ llm: answer.llm }), documentId, { question: 'Metro hotel cap?' });

    expect(answer.prompts[0]!.messages).toHaveLength(1);
    expect(answer.prompts[0]!.system).not.toContain(HISTORY_RULE);
  });

  it('returns 404 for a conversation of another document and for an unknown one', async () => {
    const { llm } = recordingLlm('Rs 4,500 per night [1].');
    const app = appWith({ llm });
    const first = parseSse(
      (await ask(app, otherDocumentId, { question: 'Metro hotel cap?' })).text,
    );
    const foreignId = first[0]!.data.conversationId;

    for (const conversationId of [foreignId, '00000000-0000-4000-8000-000000000000']) {
      const res = await ask(app, documentId, { question: 'And elsewhere?', conversationId });
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('CONVERSATION_NOT_FOUND');

      const stored = await request(app).get(
        `/documents/${documentId}/conversations/${conversationId}`,
      );
      expect(stored.status).toBe(404);
      expect(stored.body.error.code).toBe('CONVERSATION_NOT_FOUND');
    }
  });

  it('rejects conversation ids that are not UUIDs', async () => {
    const { llm } = recordingLlm('unused');
    const app = appWith({ llm });

    const res = await ask(app, documentId, { question: 'And elsewhere?', conversationId: 'abc' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_INPUT');

    const stored = await request(app).get(`/documents/${documentId}/conversations/abc`);
    expect(stored.status).toBe(400);
    expect(stored.body.error.code).toBe('INVALID_ID');
  });

  it('treats a null conversation id as a new conversation', async () => {
    const { llm } = recordingLlm('Rs 4,500 per night [1].');
    const res = await ask(appWith({ llm }), documentId, {
      question: 'Metro hotel cap?',
      conversationId: null,
    });

    expect(res.status).toBe(200);
    expect(parseSse(res.text)[0]!.data.conversationId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('saves nothing when the answer fails halfway', async () => {
    const broken: LlmClient = {
      async *stream() {
        yield { type: 'text', text: 'Rs 4,' };
        throw new Error('connection lost');
      },
    };
    const app = appWith({ llm: broken });

    const events = parseSse((await ask(app, documentId, { question: 'Metro hotel cap?' })).text);
    expect(events.map((e) => e.event)).toEqual(['meta', 'sources', 'token', 'error']);

    const conversationId = events[0]!.data.conversationId;
    const stored = await request(app).get(
      `/documents/${documentId}/conversations/${conversationId}`,
    );
    expect(stored.body).toEqual({ conversationId, messages: [] });
  });
});

describe('trimHistory', () => {
  const exchange = (n: number, answer = `Answer ${n}.`): ChatMessage[] => [
    { role: 'user', content: `Question ${n}?` },
    { role: 'assistant', content: answer },
  ];

  it('keeps only the newest messages', () => {
    const messages = [...exchange(1), ...exchange(2), ...exchange(3)];

    expect(trimHistory(messages, { maxMessages: 4, maxTokens: 1000 })).toEqual([
      ...exchange(2),
      ...exchange(3),
    ]);
  });

  it('cuts a long answer to the maximum length', () => {
    const [, answer] = trimHistory(exchange(1, 'x'.repeat(5000)), {
      maxMessages: 6,
      maxTokens: 10_000,
    });

    expect(answer!.content).toHaveLength(MAX_ASSISTANT_CHARS);
    expect(answer!.content.endsWith('…')).toBe(true);
  });

  it('never exceeds the token budget and drops the oldest messages first', () => {
    // Each answer is 400 characters, about 100 tokens; each question about 3 tokens.
    const messages = [1, 2, 3].flatMap((n) => exchange(n, 'y'.repeat(400)));

    const kept = trimHistory(messages, { maxMessages: 6, maxTokens: 220 });

    const tokens = kept.reduce((sum, m) => sum + Math.ceil(m.content.length / 4), 0);
    expect(tokens).toBeLessThanOrEqual(220);
    expect(kept).toEqual([...exchange(2, 'y'.repeat(400)), ...exchange(3, 'y'.repeat(400))]);
  });

  it('never starts with an answer', () => {
    const messages = [...exchange(1), ...exchange(2)];

    expect(trimHistory(messages, { maxMessages: 3, maxTokens: 1000 })).toEqual(exchange(2));
  });

  it('returns no history when it is turned off', () => {
    expect(trimHistory(exchange(1), { maxMessages: 0, maxTokens: 1000 })).toEqual([]);
  });
});
