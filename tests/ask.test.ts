import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDb } from '../src/lib/db.js';
import { EmbeddingsError } from '../src/lib/embeddings.js';
import type { LlmClient, LlmEvent } from '../src/lib/llm.js';
import { createLogger } from '../src/lib/logger.js';
import { createApp } from '../src/server.js';
import { NOT_FOUND_ANSWER } from '../src/prompts/answer.js';

// Uses the Docker database. Embeddings and the LLM are fakes, so no paid API is called.
const db = createDb(
  process.env.TEST_DATABASE_URL ?? 'postgres://docchat:docchat@localhost:5433/docchat',
  () => {},
);

/** The question vector; chunks get a vector whose similarity to it we choose. */
const vectorWith = (similarity: number) => {
  const vector = Array<number>(1024).fill(0);
  vector[0] = similarity;
  vector[1] = Math.sqrt(1 - similarity ** 2);
  return vector;
};

/** A fake LLM that streams a fixed answer in two pieces. */
const fixedLlm: LlmClient = {
  async *stream() {
    yield { type: 'text', text: 'Refunds take ' };
    yield { type: 'text', text: '30 days [1].' };
    yield { type: 'usage', usage: { inputTokens: 50, outputTokens: 8 } } satisfies LlmEvent;
  },
};

function appWith(overrides: Partial<Parameters<typeof createApp>[0]> = {}) {
  return createApp({
    db,
    logger: createLogger('silent'),
    embeddings: { embed: async (texts) => texts.map(() => vectorWith(1)) },
    llm: fixedLlm,
    topK: 5,
    minSimilarity: 0.5,
    chunkSize: 800,
    chunkOverlap: 120,
    maxChunks: 2000,
    maxUploadMb: 1,
    rateLimitPerMin: 1000,
    corsOrigins: [],
    ...overrides,
  });
}

/** Splits a server-sent events body into { event, data } objects. */
function parseSse(text: string) {
  return text
    .trim()
    .split('\n\n')
    .map((block) => {
      const [eventLine, dataLine] = block.split('\n');
      return { event: eventLine!.slice(7), data: JSON.parse(dataLine!.slice(6)) };
    });
}

async function newDocument(status: string, similarities: number[] = []): Promise<string> {
  const [doc] = await db.query<{ id: string }>(
    `INSERT INTO documents (filename, mime_type, status) VALUES ('t.txt', 'text/plain', $1) RETURNING id`,
    [status],
  );
  for (const [i, similarity] of similarities.entries()) {
    await db.query(
      `INSERT INTO chunks (document_id, chunk_index, page_number, content, embedding)
       VALUES ($1, $2, $3, $4, $5)`,
      [doc!.id, i, i + 1, `Refund text ${i}`, JSON.stringify(vectorWith(similarity))],
    );
  }
  return doc!.id;
}

const ids: Record<string, string> = {};
beforeAll(async () => {
  ids.ready = await newDocument('ready', [0.6, 0.9, 0.1]);
  ids.processing = await newDocument('processing');
});

afterAll(async () => {
  await db.query('DELETE FROM documents WHERE id = ANY($1)', [Object.values(ids)]);
  await db.close();
});

const ask = (app: ReturnType<typeof appWith>, id: string, question: unknown) =>
  request(app).post(`/documents/${id}/ask`).send({ question });

describe('POST /documents/:id/ask', () => {
  it('streams meta, sources, then tokens, then done', async () => {
    const res = await ask(appWith(), ids.ready!, 'How long do refunds take?');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    const events = parseSse(res.text);
    expect(events.map((e) => e.event)).toEqual(['meta', 'sources', 'token', 'token', 'done']);
    expect(events[0]!.data).toEqual({
      conversationId: expect.any(String),
      rewrittenQuestion: null,
    });
    expect(events[1]!.data).toEqual([
      {
        chunkId: expect.any(String),
        page: 2,
        snippet: 'Refund text 1',
        score: expect.closeTo(0.9, 3),
      },
      {
        chunkId: expect.any(String),
        page: 1,
        snippet: 'Refund text 0',
        score: expect.closeTo(0.6, 3),
      },
    ]);
    expect(events[4]!.data).toEqual({
      answer: 'Refunds take 30 days [1].',
      usage: { inputTokens: 50, outputTokens: 8 },
      latencyMs: expect.any(Number),
      toolCalls: [],
      steps: 1,
    });
  });

  it('answers "not found" without calling the LLM when nothing is close enough', async () => {
    const stream = vi.fn(fixedLlm.stream);
    const res = await ask(
      appWith({ llm: { stream }, minSimilarity: 0.95 }),
      ids.ready!,
      'Weather?',
    );

    const events = parseSse(res.text);
    expect(events.map((e) => e.event)).toEqual(['meta', 'sources', 'token', 'done']);
    expect(events[1]!.data).toEqual([]);
    expect(events[3]!.data.answer).toBe(NOT_FOUND_ANSWER);
    expect(stream).not.toHaveBeenCalled();
  });

  it('sends an error event when the LLM fails mid-stream', async () => {
    const broken: LlmClient = {
      async *stream() {
        yield { type: 'text', text: 'Refunds' };
        throw new Error('connection lost');
      },
    };
    const events = parseSse((await ask(appWith({ llm: broken }), ids.ready!, 'Refunds?')).text);

    expect(events.map((e) => e.event)).toEqual(['meta', 'sources', 'token', 'error']);
    expect(events[3]!.data).toEqual({ code: 'ANSWER_FAILED', message: expect.any(String) });
  });

  it.each([
    ['a document that is still processing', 'processing', 'Refunds?', 409],
    ['an unknown document', 'unknown', 'Refunds?', 404],
    ['a question that is too short', 'ready', 'Hi', 400],
    ['a question that is too long', 'ready', 'a'.repeat(1001), 400],
    ['a question that is not a string', 'ready', 42, 400],
  ])('rejects %s', async (_name, doc, question, status) => {
    const id = ids[doc] ?? '00000000-0000-4000-8000-000000000000';
    const res = await ask(appWith(), id, question);

    expect(res.status).toBe(status);
    expect(res.body.error).toEqual({ code: expect.any(String), message: expect.any(String) });
  });

  it('returns 502 when the embeddings provider is down', async () => {
    const down = {
      embed: async () => {
        throw new EmbeddingsError('Embeddings request failed with status 503');
      },
    };
    const res = await ask(appWith({ embeddings: down }), ids.ready!, 'Refunds?');

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('PROVIDER_ERROR');
  });

  it('returns 400 for a body that is not JSON', async () => {
    const res = await request(appWith())
      .post(`/documents/${ids.ready}/ask`)
      .set('Content-Type', 'application/json')
      .send('{bad');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_BODY');
  });
});
