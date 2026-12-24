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

const appWith = (rateLimitPerMin: number, extra: { trustProxy?: number } = {}) =>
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
    ...extra,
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

  it('does not count status polling, but still counts other requests', async () => {
    const app = appWith(1);
    const statusUrl = '/documents/00000000-0000-4000-8000-000000000000';
    for (let i = 0; i < 3; i++) {
      // 404 because the fake database is empty; the point is that it is never 429.
      expect((await request(app).get(statusUrl)).status).toBe(404);
    }

    expect((await request(app).post('/documents')).status).toBe(400);
    expect((await request(app).post('/documents')).status).toBe(429);
  });

  it('behind one proxy, limits each client IP separately', async () => {
    const app = appWith(1, { trustProxy: 1 });
    const from = (ip: string) => request(app).get('/nope').set('X-Forwarded-For', ip);

    expect((await from('203.0.113.1')).status).toBe(404);
    expect((await from('203.0.113.1')).status).toBe(429);
    expect((await from('203.0.113.2')).status).toBe(404);
  });

  it('without a proxy, a faked X-Forwarded-For does not escape the limit', async () => {
    const app = appWith(1);
    const from = (ip: string) => request(app).get('/nope').set('X-Forwarded-For', ip);

    expect((await from('203.0.113.1')).status).toBe(404);
    expect((await from('203.0.113.2')).status).toBe(429);
  });

  it('serves the frontend page and script', async () => {
    const app = appWith(20);
    const page = await request(app).get('/');
    const script = await request(app).get('/app.js');

    expect(page.status).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.text).toContain('<script src="app.js"></script>');
    expect(script.status).toBe(200);
    expect(script.headers['content-type']).toContain('javascript');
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
