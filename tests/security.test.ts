import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { Db } from '../src/lib/db.js';
import { createLogger } from '../src/lib/logger.js';
import { createApp } from '../src/server.js';

const fakeDb: Db = {
  query: async () => [],
  transaction: async (work) => work(fakeDb),
  close: async () => {},
};

const appWith = (rateLimitPerMin: number) =>
  createApp({
    db: fakeDb,
    logger: createLogger('silent'),
    embeddings: { embed: async () => [] },
    llm: { stream: async function* () {} },
    topK: 5,
    minSimilarity: 0.35,
    chunkSize: 800,
    chunkOverlap: 120,
    maxChunks: 2000,
    maxUploadMb: 1,
    rateLimitPerMin,
    corsOrigins: ['http://localhost:5173'],
  });

describe('security', () => {
  it('answers the 21st request in a minute from one IP with 429', async () => {
    const app = appWith(20);
    for (let i = 0; i < 20; i++) {
      expect((await request(app).get('/nope')).status).toBe(404);
    }
    const res = await request(app).get('/nope');

    expect(res.status).toBe(429);
    expect(res.body.error).toEqual({ code: 'RATE_LIMITED', message: expect.any(String) });
  });

  it('never rate limits the health check', async () => {
    const app = appWith(1);
    await request(app).get('/nope');

    expect((await request(app).get('/nope')).status).toBe(429);
    expect((await request(app).get('/health')).status).toBe(200);
  });

  it('sets security headers', async () => {
    const res = await request(appWith(20)).get('/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('allows only listed origins', async () => {
    const app = appWith(20);
    const allowed = await request(app).get('/health').set('Origin', 'http://localhost:5173');
    const other = await request(app).get('/health').set('Origin', 'https://evil.example');

    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});
