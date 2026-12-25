import { z } from 'zod';
import type { Prompt } from '../prompts/answer.js';
import { fetchWithRetry } from './retry.js';

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

/** Many text events while the model writes, then one usage event at the end. */
export type LlmEvent = { type: 'text'; text: string } | { type: 'usage'; usage: Usage };

/** A JSON Schema that describes the input of a tool. */
export type JsonSchema = Record<string, unknown>;

/** What the model is told about a tool: its name, what it does and the input it takes. */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: JsonSchema;
}

/**
 * One part of a model turn: text, or a request to call a tool. Some providers attach an
 * opaque `signature` to a part (Gemini calls it a thought signature): it carries the model's
 * hidden reasoning between calls and must be sent back unchanged with that part.
 */
export type ContentBlock =
  | { type: 'text'; text: string; signature?: string }
  | { type: 'tool_call'; id?: string; name: string; input: unknown; signature?: string };

export type ToolCallBlock = Extract<ContentBlock, { type: 'tool_call' }>;

/** The answer of our code to one tool call. An error is sent back so the model can retry. */
export interface ToolResult {
  /** The provider's id of the call, when it gave one. */
  callId?: string;
  name: string;
  content: string;
  isError: boolean;
}

export type ToolMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | ContentBlock[] }
  | { role: 'tool'; results: ToolResult[] };

export interface ToolPrompt {
  system: string;
  messages: ToolMessage[];
  tools: ToolDefinition[];
  /** 'none' forbids tool calls, for example for the best-effort answer after the step limit. */
  toolChoice?: 'auto' | 'none';
}

/** One finished model turn: the content and why the model stopped. */
export interface ModelTurn {
  content: ContentBlock[];
  stopReason: 'answer' | 'tool_call';
  usage: Usage;
}

/** Text events while the model writes, then one end event with the whole turn. */
export type ToolLlmEvent = { type: 'text'; text: string } | { type: 'end'; turn: ModelTurn };

export interface LlmClient {
  stream(prompt: Prompt, signal?: AbortSignal): AsyncIterable<LlmEvent>;
  /**
   * Tool calling: the model sees the tools and either answers or asks to call some of them.
   * Text streams as it is written; the end event holds the content blocks and the stop reason.
   * Optional, so a client that can only stream text (such as an older test fake) still serves
   * simple mode; agent mode needs it.
   */
  streamWithTools?(prompt: ToolPrompt, signal?: AbortSignal): AsyncIterable<ToolLlmEvent>;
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
const partSchema = z.object({
  text: z.string().optional(),
  thought: z.boolean().optional(),
  thoughtSignature: z.string().optional(),
  functionCall: z
    .object({
      id: z.string().optional(),
      name: z.string(),
      args: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
});

const chunkSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({ parts: z.array(partSchema).optional() }).optional(),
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

type UsageMetadata = NonNullable<z.infer<typeof chunkSchema>['usageMetadata']>;

/** The model's hidden thinking also counts as output. */
const toUsage = (meta: UsageMetadata): Usage => ({
  inputTokens: meta.promptTokenCount,
  outputTokens: meta.candidatesTokenCount + meta.thoughtsTokenCount,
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

function toGeminiPart(block: ContentBlock) {
  const signature = block.signature ? { thoughtSignature: block.signature } : {};
  if (block.type === 'text') return { text: block.text, ...signature };
  return {
    functionCall: { ...(block.id ? { id: block.id } : {}), name: block.name, args: block.input },
    ...signature,
  };
}

/** Gemini receives tool results as a user turn of functionResponse parts, one per call. */
function toGeminiContent(message: ToolMessage) {
  if (message.role === 'tool') {
    return {
      role: 'user',
      parts: message.results.map((result) => ({
        functionResponse: {
          ...(result.callId ? { id: result.callId } : {}),
          name: result.name,
          // Gemini reads "output" as the result and "error" as a failure the model can react to.
          response: result.isError ? { error: result.content } : { output: result.content },
        },
      })),
    };
  }
  if (typeof message.content === 'string') {
    return {
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: message.content }],
    };
  }
  return { role: 'model', parts: message.content.map(toGeminiPart) };
}

function toGeminiToolBody({ system, messages, tools, toolChoice = 'auto' }: ToolPrompt) {
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: messages.map(toGeminiContent),
    ...(tools.length > 0
      ? {
          tools: [{ functionDeclarations: tools }],
          toolConfig: { functionCallingConfig: { mode: toolChoice === 'none' ? 'NONE' : 'AUTO' } },
        }
      : {}),
  };
}

/** Adds one streamed part to the turn: text pieces join one block, tool calls stay separate. */
function addPart(content: ContentBlock[], part: z.infer<typeof partSchema>): void {
  const signature = part.thoughtSignature;
  if (part.functionCall) {
    const { id, name, args } = part.functionCall;
    content.push({ type: 'tool_call', id, name, input: args ?? {}, signature });
    return;
  }
  // Hidden reasoning is not part of the answer, but its signature must go back to the model.
  const text = part.thought ? '' : (part.text ?? '');
  if (!text && !signature) return;
  const last = content.at(-1);
  if (last?.type === 'text' && !(last.signature && signature)) {
    last.text += text;
    last.signature ??= signature;
  } else {
    content.push({ type: 'text', text, signature });
  }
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

  async function openStream(body: unknown, signal: AbortSignal) {
    const send = () =>
      fetchFn(url, {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
    const response = await fetchWithRetry(send, { maxRetries, baseDelayMs, signal });
    // Status only: the response body could echo our prompt.
    if (!response.ok) throw new LlmError(`LLM request failed with status ${response.status}`);
    if (!response.body) throw new LlmError('LLM returned an empty response');
    return response.body;
  }

  /** One request to the model: yields its parsed chunks and turns every failure into LlmError. */
  async function* chunks(body: unknown, callerSignal?: AbortSignal) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = callerSignal ? AbortSignal.any([timeout, callerSignal]) : timeout;
    try {
      for await (const data of readSseData(await openStream(body, signal))) {
        yield chunkSchema.parse(JSON.parse(data));
      }
    } catch (cause) {
      if (cause instanceof LlmError) throw cause;
      throw new LlmError('LLM provider is not reachable or sent a bad response', { cause });
    }
  }

  return {
    async *stream(prompt, callerSignal) {
      let usage: Usage = { inputTokens: 0, outputTokens: 0 };
      let hasText = false;
      for await (const { candidates, usageMetadata } of chunks(
        toGeminiBody(prompt),
        callerSignal,
      )) {
        for (const part of candidates?.[0]?.content?.parts ?? []) {
          if (!part.text || part.thought) continue;
          hasText = true;
          yield { type: 'text', text: part.text };
        }
        if (usageMetadata) usage = toUsage(usageMetadata);
      }
      // A blocked answer arrives as a normal response without any text.
      if (!hasText) throw new LlmError('LLM returned no answer');
      yield { type: 'usage', usage };
    },

    async *streamWithTools(prompt, callerSignal) {
      const content: ContentBlock[] = [];
      let usage: Usage = { inputTokens: 0, outputTokens: 0 };
      const body = toGeminiToolBody(prompt);
      for await (const { candidates, usageMetadata } of chunks(body, callerSignal)) {
        for (const part of candidates?.[0]?.content?.parts ?? []) {
          if (part.text && !part.thought && !part.functionCall) {
            yield { type: 'text', text: part.text };
          }
          addPart(content, part);
        }
        if (usageMetadata) usage = toUsage(usageMetadata);
      }
      const hasToolCall = content.some((block) => block.type === 'tool_call');
      const hasText = content.some((block) => block.type === 'text' && block.text.trim() !== '');
      if (!hasToolCall && !hasText) throw new LlmError('LLM returned no answer');
      yield {
        type: 'end',
        turn: { content, stopReason: hasToolCall ? 'tool_call' : 'answer', usage },
      };
    },
  };
}
