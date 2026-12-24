import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from '../src/lib/db.js';
import { EmbeddingsError, type EmbeddingsClient } from '../src/lib/embeddings.js';
import { createLogger } from '../src/lib/logger.js';
import { ingestDocument } from '../src/services/ingest.service.js';

// Uses the Docker database. The embeddings are fake, so no paid API is called.
const databaseUrl =
  process.env.TEST_DATABASE_URL ?? 'postgres://docchat:docchat@localhost:5433/docchat';
const DIM = 1024;

/** Returns the same vector for the same text, so results never change between runs. */
const fakeEmbeddings: EmbeddingsClient = {
  embed: async (texts) =>
    texts.map((text) => Array.from({ length: DIM }, (_, i) => (text.length + i) % 7)),
};

let db: Db;
const createdIds: string[] = [];

beforeAll(() => {
  db = createDb(databaseUrl, () => {});
});

afterAll(async () => {
  await db.query('DELETE FROM documents WHERE id = ANY($1)', [createdIds]);
  await db.close();
});

async function newDocument(): Promise<string> {
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO documents (filename, mime_type) VALUES ('test.txt', 'text/plain') RETURNING id`,
  );
  createdIds.push(row!.id);
  return row!.id;
}

async function ingest(id: string, text: string, embeddings: EmbeddingsClient, maxChunks = 2000) {
  const deps = {
    db,
    embeddings,
    logger: createLogger('silent'),
    chunkSize: 200,
    chunkOverlap: 40,
    maxChunks,
  };
  await ingestDocument(deps, id, Buffer.from(text), 'text/plain');
}

async function documentState(id: string) {
  const [doc] = await db.query<{ status: string; error: string | null; page_count: number | null }>(
    'SELECT status, error, page_count FROM documents WHERE id = $1',
    [id],
  );
  const [{ count }] = (await db.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM chunks WHERE document_id = $1 AND embedding IS NOT NULL',
    [id],
  )) as [{ count: number }];
  return { ...doc, chunks: count };
}

const text = Array.from({ length: 30 }, (_, i) => `Sentence number ${i} is here.`).join(' ');

describe('ingestDocument', () => {
  it('stores chunks with embeddings and marks the document ready', async () => {
    const id = await newDocument();

    await ingest(id, text, fakeEmbeddings);

    const state = await documentState(id);
    expect(state).toMatchObject({ status: 'ready', page_count: 1, error: null });
    expect(state.chunks).toBeGreaterThan(1);
  });

  it('marks the document failed when embeddings fail', async () => {
    const id = await newDocument();
    const failing: EmbeddingsClient = {
      embed: async () => {
        throw new EmbeddingsError('Embeddings request failed with status 500');
      },
    };

    await ingest(id, text, failing);

    expect(await documentState(id)).toMatchObject({
      status: 'failed',
      error: 'Embeddings request failed with status 500',
      chunks: 0,
    });
  });

  it('saves no chunks when one insert fails halfway', async () => {
    const id = await newDocument();
    // The second vector has the wrong size, so its insert fails after the first one worked.
    const halfBroken: EmbeddingsClient = {
      embed: async (texts) => texts.map((_, i) => Array(i === 1 ? 3 : DIM).fill(0.1)),
    };

    await ingest(id, text, halfBroken);

    expect(await documentState(id)).toMatchObject({ status: 'failed', chunks: 0 });
  });

  it('fails a file without text', async () => {
    const id = await newDocument();

    await ingest(id, '   \n  ', fakeEmbeddings);

    expect(await documentState(id)).toMatchObject({
      status: 'failed',
      error: 'The file has no readable text',
    });
  });

  it('fails a document with too many chunks before embedding anything', async () => {
    const id = await newDocument();
    const embed = vi.fn(fakeEmbeddings.embed);

    await ingest(id, text, { embed }, 2);

    expect(await documentState(id)).toMatchObject({
      status: 'failed',
      error: 'The document is too long: more than 2 chunks',
      chunks: 0,
    });
    expect(embed).not.toHaveBeenCalled();
  });

  it('stores text that contained control characters', async () => {
    const id = await newDocument();

    // Postgres rejects NUL (\u0000) in text columns, so this only works after cleaning.
    await ingest(id, `Refunds\u0000 take\u001b[31m 30 days.`, fakeEmbeddings);

    const [chunk] = await db.query<{ content: string }>(
      'SELECT content FROM chunks WHERE document_id = $1',
      [id],
    );
    // The chunker also collapses the double space that the replacement leaves.
    expect(chunk!.content).toBe('Refunds take [31m 30 days.');
  });
});
