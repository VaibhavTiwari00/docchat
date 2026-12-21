import { describe, expect, it } from 'vitest';
import { createOpenAiEmbeddings, EmbeddingsError } from '../src/lib/embeddings.js';

/** A fake fetch that answers with the given statuses in order, so no real API is called. */
function fakeFetch(statuses: number[]) {
  const calls: string[][] = [];
  const fetchFn = (async (_url, init) => {
    const { input } = JSON.parse(String(init?.body)) as { input: string[] };
    calls.push(input);
    const status = statuses.shift() ?? 200;
    const data = input.map((_, index) => ({ index, embedding: [index, 1] }));
    return new Response(JSON.stringify({ data }), { status });
  }) as typeof fetch;
  return { fetchFn, calls };
}

const options = { apiKey: 'test', model: 'test', dimensions: 2, baseDelayMs: 0 };

describe('createOpenAiEmbeddings', () => {
  it('sends texts in batches and keeps their order', async () => {
    const { fetchFn, calls } = fakeFetch([]);
    const client = createOpenAiEmbeddings({ ...options, batchSize: 2, fetchFn });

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
    const client = createOpenAiEmbeddings({ ...options, fetchFn });

    await expect(client.embed(['a'])).resolves.toHaveLength(1);
    expect(calls).toHaveLength(3);
  });

  it('throws EmbeddingsError after the last retry', async () => {
    const { fetchFn, calls } = fakeFetch([500, 500, 500, 500]);
    const client = createOpenAiEmbeddings({ ...options, fetchFn });

    await expect(client.embed(['a'])).rejects.toBeInstanceOf(EmbeddingsError);
    expect(calls).toHaveLength(4);
  });

  it('does not retry a 400', async () => {
    const { fetchFn, calls } = fakeFetch([400]);
    const client = createOpenAiEmbeddings({ ...options, fetchFn });

    await expect(client.embed(['a'])).rejects.toThrow('status 400');
    expect(calls).toHaveLength(1);
  });
});
