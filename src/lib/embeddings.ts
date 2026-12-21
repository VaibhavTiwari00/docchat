import { z } from 'zod';

/**
 * An embedding is a list of numbers that stands for the meaning of a text.
 * Texts with similar meaning get lists that point in a similar direction,
 * so we can find related text by comparing numbers instead of words.
 * The same model must embed the chunks and the questions, or the numbers do not match.
 */
export interface EmbeddingsClient {
  /** Voyage embeds documents and questions a little differently, so say which one this is. */
  embed(texts: string[], inputType?: InputType): Promise<number[][]>;
}

export type InputType = 'document' | 'query';
export type EmbeddingProvider = 'openai' | 'voyage';

export class EmbeddingsError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'EmbeddingsError';
  }
}

export interface EmbeddingsOptions {
  provider: EmbeddingProvider;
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

/** The two providers differ only in the URL and the request body; the response is the same. */
const providers = {
  openai: {
    url: 'https://api.openai.com/v1/embeddings',
    body: (model: string, input: string[], dimensions: number) => ({ model, input, dimensions }),
  },
  voyage: {
    url: 'https://api.voyageai.com/v1/embeddings',
    body: (model: string, input: string[], dimensions: number, inputType: InputType) => ({
      model,
      input,
      input_type: inputType,
      output_dimension: dimensions,
    }),
  },
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 429 means too many requests, 5xx means the provider failed: both may work if we wait. */
const isRetryable = (status: number) => status === 429 || status >= 500;

export function createEmbeddings(options: EmbeddingsOptions): EmbeddingsClient {
  const {
    provider,
    apiKey,
    model,
    dimensions,
    batchSize = 64,
    maxRetries = 3,
    baseDelayMs = 500,
    fetchFn = fetch,
  } = options;

  const { url, body } = providers[provider];

  async function embedBatch(texts: string[], inputType: InputType): Promise<number[][]> {
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await fetchFn(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body(model, texts, dimensions, inputType)),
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
    async embed(texts, inputType = 'document') {
      const vectors: number[][] = [];
      // Send texts in batches: one request per text would be slow and hit rate limits.
      for (let i = 0; i < texts.length; i += batchSize) {
        vectors.push(...(await embedBatch(texts.slice(i, i + batchSize), inputType)));
      }
      return vectors;
    },
  };
}
