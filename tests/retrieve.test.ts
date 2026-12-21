import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDb } from '../src/lib/db.js';
import { retrieveChunks } from '../src/services/retrieve.service.js';

// Uses the Docker database. The embeddings are fake, so no paid API is called.
const db = createDb(
  process.env.TEST_DATABASE_URL ?? 'postgres://docchat:docchat@localhost:5433/docchat',
  () => {},
);

/** Builds a vector whose cosine similarity to the question vector is exactly `similarity`. */
const vectorWith = (similarity: number) => {
  const vector = Array<number>(1024).fill(0);
  vector[0] = similarity;
  vector[1] = Math.sqrt(1 - similarity ** 2);
  return vector;
};

const embed = vi.fn(async (texts: string[]) => texts.map(() => vectorWith(1)));
const deps = { db, embeddings: { embed }, topK: 2, minSimilarity: 0.25 };

async function newDocument(similarities: number[]): Promise<string> {
  const [doc] = await db.query<{ id: string }>(
    `INSERT INTO documents (filename, mime_type, status) VALUES ('t.txt', 'text/plain', 'ready') RETURNING id`,
  );
  for (const [i, similarity] of similarities.entries()) {
    await db.query(
      `INSERT INTO chunks (document_id, chunk_index, page_number, content, embedding)
       VALUES ($1, $2, $3, $4, $5)`,
      [doc!.id, i, i + 1, `chunk ${similarity}`, JSON.stringify(vectorWith(similarity))],
    );
  }
  return doc!.id;
}

let documentId: string;
let unrelatedId: string;

beforeAll(async () => {
  documentId = await newDocument([0.3, 0.9, 0.1, 0.6]);
  unrelatedId = await newDocument([0.1, 0.99]);
});

afterAll(async () => {
  await db.query('DELETE FROM documents WHERE id = ANY($1)', [[documentId, unrelatedId]]);
  await db.close();
});

describe('retrieveChunks', () => {
  it('returns the best chunks of this document only, best first', async () => {
    const chunks = await retrieveChunks(deps, documentId, 'question');

    expect(chunks.map((c) => c.content)).toEqual(['chunk 0.9', 'chunk 0.6']);
    expect(chunks[0]).toMatchObject({ page: 2, score: expect.closeTo(0.9, 3) });
  });

  it('drops chunks below the minimum similarity', async () => {
    const chunks = await retrieveChunks({ ...deps, topK: 10 }, documentId, 'question');
    expect(chunks.map((c) => c.content)).toEqual(['chunk 0.9', 'chunk 0.6', 'chunk 0.3']);

    const none = await retrieveChunks({ ...deps, minSimilarity: 0.95 }, documentId, 'question');
    expect(none).toEqual([]);
  });

  it('embeds the question as a query, not as a document', async () => {
    await retrieveChunks(deps, documentId, 'What is the refund policy?');

    expect(embed).toHaveBeenLastCalledWith(['What is the refund policy?'], 'query');
  });
});
