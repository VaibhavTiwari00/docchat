import { describe, expect, it } from 'vitest';
import { createEmbeddings, EmbeddingsError } from '../src/lib/embeddings.js';

/** A fake fetch that answers with the given statuses in order, so no real API is called. */
function fakeFetch(statuses: number[]) {
  const calls: string[][] = [];
  const bodies: Record<string, unknown>[] = [];
  const fetchFn = (async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { input: string[] };
    bodies.push(body);
    calls.push(body.input);
    const status = statuses.shift() ?? 200;
    const data = body.input.map((_, index) => ({ index, embedding: [index, 1] }));
    return new Response(JSON.stringify({ data }), { status });
  }) as typeof fetch;
  return { fetchFn, calls, bodies };
}

const options = {
  provider: 'voyage',
  apiKey: 'test',
  model: 'test',
  dimensions: 2,
  baseDelayMs: 0,
} as const;

describe('createEmbeddings', () => {
  it('sends texts in batches and keeps their order', async () => {
    const { fetchFn, calls } = fakeFetch([]);
    const client = createEmbeddings({ ...options, batchSize: 2, fetchFn });

    const vectors = await client.embed(['a', 'b', 'c']);

    expect(calls).toEqual([['a', 'b'], ['c']]);
    expect(vectors).toEqual([
      [0, 1],
      [1, 1],
      [0, 1],
    ]);
  });

  it('retries on 429 and 5xx', async () => {
    const { fetchFn, calls } = fakeFetch([429, 503, 200]);
    const client = createEmbeddings({ ...options, fetchFn });

    await expect(client.embed(['a'])).resolves.toHaveLength(1);
    expect(calls).toHaveLength(3);
  });

  it('throws EmbeddingsError after the last retry', async () => {
    const { fetchFn, calls } = fakeFetch([500, 500, 500, 500]);
    const client = createEmbeddings({ ...options, fetchFn });

    await expect(client.embed(['a'])).rejects.toBeInstanceOf(EmbeddingsError);
    expect(calls).toHaveLength(4);
  });

  it('does not retry a 400', async () => {
    const { fetchFn, calls } = fakeFetch([400]);
    const client = createEmbeddings({ ...options, fetchFn });

    await expect(client.embed(['a'])).rejects.toThrow('status 400');
    expect(calls).toHaveLength(1);
  });

  it('stops the request and its retries when the signal is aborted', async () => {
    let calls = 0;
    // A request that never answers, until its signal aborts it.
    const fetchFn = ((_url, init) => {
      calls += 1;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), {
          once: true,
        });
      });
    }) as typeof fetch;
    const client = createEmbeddings({ ...options, fetchFn });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 10);

    await expect(client.embed(['a'], 'query', controller.signal)).rejects.toBeInstanceOf(
      EmbeddingsError,
    );
    expect(calls).toBe(1);
  });

  it('tells Voyage whether it embeds documents or a question', async () => {
    const { fetchFn, bodies } = fakeFetch([]);
    const client = createEmbeddings({ ...options, fetchFn });

    await client.embed(['a']);
    await client.embed(['b'], 'query');

    expect(bodies.map((b) => b.input_type)).toEqual(['document', 'query']);
    expect(bodies[0]?.output_dimension).toBe(2);
  });
});
