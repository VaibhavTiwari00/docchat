import request from 'supertest';
import { expect, it } from 'vitest';
import type { Db } from '../src/lib/db.js';
import { createLogger } from '../src/lib/logger.js';
import { createApp } from '../src/server.js';

const fakeDb: Db = {
  query: async () => [],
  transaction: async (work) => work(fakeDb),
  close: async () => {},
};

it('GET /health returns 200 when the database is up', async () => {
  const app = createApp({
    db: fakeDb,
    logger: createLogger('silent'),
    embeddings: { embed: async () => [] },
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

  const res = await request(app).get('/health');

  expect(res.status).toBe(200);
  expect(res.body).toEqual({ status: 'ok', db: 'up' });
});
