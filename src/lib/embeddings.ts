import { z } from 'zod';

/**
 * An embedding is a list of numbers that stands for the meaning of a text.
 * Texts with similar meaning get lists that point in a similar direction,
 * so we can find related text by comparing numbers instead of words.
 * The same model must embed the chunks and the questions, or the numbers do not match.
 */
export interface EmbeddingsClient {
  embed(texts: string[]): Promise<number[][]>;
}

export class EmbeddingsError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'EmbeddingsError';
  }
}

export interface OpenAiEmbeddingsOptions {
  apiKey: string;
  model: string;
  dimensions: number;
  batchSize?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  fetchFn?: typeof fetch;
}

// Never trust outside data: check the response shape before using it.
const responseSchema = z.object({
  data: z.array(z.object({ index: z.number(), embedding: z.array(z.number()) })),
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 429 means too many requests, 5xx means the provider failed: both may work if we wait. */
const isRetryable = (status: number) => status === 429 || status >= 500;

export function createOpenAiEmbeddings(options: OpenAiEmbeddingsOptions): EmbeddingsClient {
  const {
    apiKey,
    model,
    dimensions,
    batchSize = 64,
    maxRetries = 3,
    baseDelayMs = 500,
    fetchFn = fetch,
  } = options;

  async function embedBatch(texts: string[]): Promise<number[][]> {
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await fetchFn('https://api.openai.com/v1/embeddings', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, input: texts, dimensions }),
          signal: AbortSignal.timeout(30_000),
        });
      } catch (cause) {
        // Network error or timeout: worth another try.
        if (attempt < maxRetries) {
          await sleep(baseDelayMs * 2 ** attempt);
          continue;
        }
        throw new EmbeddingsError('Embeddings provider is not reachable', { cause });
      }

      if (response.ok) {
        const { data } = responseSchema.parse(await response.json());
        const vectors = data.sort((a, b) => a.index - b.index).map((item) => item.embedding);
        if (vectors.length !== texts.length || vectors.some((v) => v.length !== dimensions)) {
          throw new EmbeddingsError('Embeddings response has the wrong size');
        }
        return vectors;
      }

      if (isRetryable(response.status) && attempt < maxRetries) {
        // Exponential backoff: wait 0.5s, 1s, 2s... so a busy provider can recover.
        await sleep(baseDelayMs * 2 ** attempt);
        continue;
      }
      // Status only: the response body could echo our input text.
      throw new EmbeddingsError(`Embeddings request failed with status ${response.status}`);
    }
  }

  return {
    async embed(texts) {
      const vectors: number[][] = [];
      // Send texts in batches: one request per text would be slow and hit rate limits.
      for (let i = 0; i < texts.length; i += batchSize) {
        vectors.push(...(await embedBatch(texts.slice(i, i + batchSize))));
      }
      return vectors;
    },
  };
}
