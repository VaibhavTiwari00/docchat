import { readFile } from 'node:fs/promises';
import request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createDb } from '../src/lib/db.js';
import { createLogger } from '../src/lib/logger.js';
import { createApp } from '../src/server.js';

// Uses the Docker database. The embeddings are fake, so no paid API is called.
const db = createDb(
  process.env.TEST_DATABASE_URL ?? 'postgres://docchat:docchat@localhost:5433/docchat',
  () => {},
);
const app = createApp({
  db,
  logger: createLogger('silent'),
  embeddings: { embed: async (texts) => texts.map(() => Array<number>(1024).fill(0.1)) },
  llm: { stream: async function* () {} },
  topK: 5,
  minSimilarity: 0.25,
  chunkSize: 800,
  chunkOverlap: 120,
  maxChunks: 2000,
  maxUploadMb: 1,
  rateLimitPerMin: 1000,
  corsOrigins: [],
});
const createdIds: string[] = [];

afterAll(async () => {
  await db.query('DELETE FROM documents WHERE id = ANY($1)', [createdIds]);
  await db.close();
});

const upload = (file: Buffer, name: string) =>
  request(app).post('/documents').attach('file', file, name);

describe('documents', () => {
  it('accepts a PDF, then reports it ready', async () => {
    const pdf = await readFile(new URL('./fixtures/sample.pdf', import.meta.url));

    const res = await upload(pdf, 'sample.pdf');
    createdIds.push(res.body.id);

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ filename: 'sample.pdf', status: 'processing' });

    await vi.waitFor(
      async () => {
        const doc = await request(app).get(`/documents/${res.body.id}`);
        expect(doc.body).toEqual({
          id: res.body.id,
          filename: 'sample.pdf',
          status: 'ready',
          page_count: 2,
        });
      },
      { timeout: 4000 },
    );
  });

  it.each([
    ['an empty file', Buffer.alloc(0), 'empty.txt', 400],
    ['a PNG named .pdf', Buffer.from('89504e470d0a1a0a00000000', 'hex'), 'fake.pdf', 415],
    ['a file above the limit', Buffer.alloc(1024 * 1024 + 1, 'a'), 'big.txt', 413],
  ])('rejects %s', async (_name, file, filename, status) => {
    const res = await upload(file, filename);

    expect(res.status).toBe(status);
    expect(res.body.error).toEqual({ code: expect.any(String), message: expect.any(String) });
  });

  it('rejects a request without a file', async () => {
    expect((await request(app).post('/documents')).status).toBe(400);
  });

  it('returns 404 for an unknown id and 400 for an invalid one', async () => {
    const unknown = await request(app).get('/documents/00000000-0000-4000-8000-000000000000');
    expect(unknown.status).toBe(404);
    expect((await request(app).get('/documents/abc')).status).toBe(400);
  });
});
