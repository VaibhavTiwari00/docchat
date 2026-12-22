import { z } from 'zod';
import type { Prompt } from '../prompts/answer.js';
import { fetchWithRetry } from './retry.js';

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

/** Many text events while the model writes, then one usage event at the end. */
export type LlmEvent = { type: 'text'; text: string } | { type: 'usage'; usage: Usage };

export interface LlmClient {
  stream(prompt: Prompt, signal?: AbortSignal): AsyncIterable<LlmEvent>;
}

export class LlmError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LlmError';
  }
}

export interface GeminiOptions {
  apiKey: string;
  model: string;
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  fetchFn?: typeof fetch;
}

// Never trust outside data: read only the fields we need, and allow missing ones.
const chunkSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z
              .array(z.object({ text: z.string().optional(), thought: z.boolean().optional() }))
              .optional(),
          })
          .optional(),
      }),
    )
    .optional(),
  usageMetadata: z
    .object({
      promptTokenCount: z.number().default(0),
      candidatesTokenCount: z.number().default(0),
      thoughtsTokenCount: z.number().default(0),
    })
    .optional(),
});

/**
 * Server-sent events (SSE) are plain text sent over one open response.
 * Each event is a line that starts with "data: ". The network can cut the text anywhere,
 * so we keep the unfinished last line until the rest of it arrives.
 */
async function* readSseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const bytes of body) {
    buffer += decoder.decode(bytes, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) if (line.startsWith('data:')) yield line.slice(5);
  }
  if (buffer.startsWith('data:')) yield buffer.slice(5);
}

function toGeminiBody({ system, messages }: Prompt) {
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: messages.map(({ role, content }) => ({
      role: role === 'assistant' ? 'model' : 'user',
      parts: [{ text: content }],
    })),
  };
}

export function createGeminiClient(options: GeminiOptions): LlmClient {
  const {
    apiKey,
    model,
    timeoutMs = 60_000,
    maxRetries = 2,
    baseDelayMs = 1000,
    fetchFn = fetch,
  } = options;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;

  async function openStream(prompt: Prompt, signal: AbortSignal) {
    const send = () =>
      fetchFn(url, {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(toGeminiBody(prompt)),
        signal,
      });
    const response = await fetchWithRetry(send, { maxRetries, baseDelayMs, signal });
    // Status only: the response body could echo our prompt.
    if (!response.ok) throw new LlmError(`LLM request failed with status ${response.status}`);
    if (!response.body) throw new LlmError('LLM returned an empty response');
    return response.body;
  }

  return {
    async *stream(prompt, callerSignal) {
      const timeout = AbortSignal.timeout(timeoutMs);
      const signal = callerSignal ? AbortSignal.any([timeout, callerSignal]) : timeout;
      let usage: Usage = { inputTokens: 0, outputTokens: 0 };
      let hasText = false;

      try {
        for await (const data of readSseData(await openStream(prompt, signal))) {
          const { candidates, usageMetadata } = chunkSchema.parse(JSON.parse(data));
          for (const part of candidates?.[0]?.content?.parts ?? []) {
            if (!part.text || part.thought) continue;
            hasText = true;
            yield { type: 'text', text: part.text };
          }
          if (usageMetadata) {
            const { promptTokenCount, candidatesTokenCount, thoughtsTokenCount } = usageMetadata;
            // The model's hidden thinking also counts as output.
            usage = {
              inputTokens: promptTokenCount,
              outputTokens: candidatesTokenCount + thoughtsTokenCount,
            };
          }
        }
      } catch (cause) {
        if (cause instanceof LlmError) throw cause;
        throw new LlmError('LLM provider is not reachable or sent a bad response', { cause });
      }

      // A blocked answer arrives as a normal response without any text.
      if (!hasText) throw new LlmError('LLM returned no answer');
      yield { type: 'usage', usage };
    },
  };
}
