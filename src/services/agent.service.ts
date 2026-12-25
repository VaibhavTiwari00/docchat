import type { Db } from '../lib/db.js';
import { EmbeddingsError } from '../lib/embeddings.js';
import {
  LlmError,
  type LlmClient,
  type ModelTurn,
  type ToolCallBlock,
  type ToolMessage,
  type ToolPrompt,
  type ToolResult,
  type Usage,
} from '../lib/llm.js';
import type { Logger } from '../lib/logger.js';
import {
  agentSystemPrompt,
  buildAgentQuestion,
  formatToolResult,
  stepLimitNote,
  type NumberedChunk,
} from '../prompts/agent.js';
import { historyMessages, type ChatMessage } from '../prompts/answer.js';
import {
  tools as defaultTools,
  parseToolInput,
  toToolDefinitions,
  ToolError,
  type Tool,
} from '../tools/index.js';
import { searchDocument } from '../tools/searchDocument.js';
import type { RetrievedChunk, RetrieveDeps } from './retrieve.service.js';
import type { Source, SourceList } from './sources.js';

/** A tool that takes longer than this is stopped, and the model is told so. */
export const TOOL_TIMEOUT_MS = 10_000;

/**
 * AGENT_MAX_STEPS limits model calls, not tool calls: one turn can ask for many calls at
 * once, by mistake or because text in the document told it to. Each call costs time and
 * an embedding request, so only this many run per turn, and per answer (the first search
 * included). Calls beyond that get an error result, and the model can still answer.
 */
export const MAX_TOOL_CALLS_PER_TURN = 5;
export const MAX_TOOL_CALLS_PER_ANSWER = 10;

const TOO_MANY_AT_ONCE = {
  text: 'Too many tool calls at once; make fewer, more targeted calls.',
  code: 'TOO_MANY_CALLS',
};
const TOO_MANY_IN_ANSWER = {
  text: 'The tool call limit for this answer is reached; answer with the excerpts you have.',
  code: 'TOO_MANY_CALLS',
};

export interface AgentDeps {
  llm: LlmClient;
  db: Db;
  logger: Logger;
  retrieval: RetrieveDeps;
  /** The most model calls that may use tools; then one more call writes the answer. */
  maxSteps: number;
  toolTimeoutMs?: number;
  /** The tools the model may call; tests can pass their own. */
  tools?: readonly Tool[];
}

export interface AgentInput {
  documentId: string;
  /** The user's own words; they go to the model. */
  question: string;
  history: ChatMessage[];
  /** The first search, done by our code with the rewritten question before the stream. */
  firstSearch: { query: string; chunks: RetrievedChunk[]; ms: number };
  /** Numbers every source of the answer; the first search's are 1, 2, 3... */
  sources: SourceList;
}

/** Live progress for the client. Never holds document text: only names, inputs and timings. */
export type ToolEventData =
  | { name: string; status: 'started'; input?: Record<string, unknown> }
  | { name: string; status: 'finished'; ms: number; ok: boolean };

export interface ToolCallRecord {
  name: string;
  ms: number;
}

export type AgentEvent =
  | { event: 'sources'; data: Source[] }
  | { event: 'tool'; data: ToolEventData }
  | { event: 'token'; data: { text: string } };

export interface AgentResult {
  answer: string;
  usage: Usage;
  toolCalls: ToolCallRecord[];
  /** Model calls made, including the best-effort answer after the limit. */
  steps: number;
}

class ToolTimeoutError extends Error {
  constructor(ms: number) {
    super(`The tool did not finish within ${ms / 1000} seconds.`);
    this.name = 'ToolTimeoutError';
  }
}

/** Runs work with its own time limit; it also stops when the request is aborted. */
async function withTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  ms: number,
  parent?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(ms);
  const signal = parent ? AbortSignal.any([timeout, parent]) : timeout;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(timeout.aborted ? new ToolTimeoutError(ms) : signal.reason);
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    work(signal)
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/** What the model reads when a tool fails. Only our own messages are passed on. */
function errorText(err: unknown): { text: string; code: string } {
  if (err instanceof ToolError) return { text: err.message, code: 'TOOL_ERROR' };
  if (err instanceof ToolTimeoutError) return { text: err.message, code: 'TIMEOUT' };
  if (err instanceof EmbeddingsError) {
    return { text: 'Search is not available right now.', code: 'PROVIDER_ERROR' };
  }
  return { text: 'The tool failed.', code: 'FAILED' };
}

const addUsage = (a: Usage, b: Usage): Usage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
});

interface CallOutcome {
  result: ToolResult;
  record: ToolCallRecord;
}

/**
 * Runs one tool call and reports it: started, sources (if any), finished. Unknown tools,
 * invalid input, failures and timeouts become an error result for the model, which can
 * then try again: a tool problem never ends the request. A call over the limits is
 * refused the same way, without running.
 */
async function* runToolCall(
  call: ToolCallBlock,
  deps: AgentDeps,
  input: AgentInput,
  signal: AbortSignal | undefined,
  refusal?: { text: string; code: string },
): AsyncGenerator<AgentEvent, CallOutcome> {
  const started = Date.now();
  const tool = (deps.tools ?? defaultTools).find((candidate) => candidate.name === call.name);
  // The model chose this name; keep it short before it reaches the client and the logs.
  const name = tool?.name ?? call.name.slice(0, 64);
  const inputBytes = JSON.stringify(call.input ?? null).length;

  const finish = (ok: boolean, content: string, code?: string) => {
    const ms = Date.now() - started;
    deps.logger.info(
      { tool: name, inputBytes, ms, ok, ...(code ? { error: code } : {}) },
      'tool call',
    );
    return {
      event: { event: 'tool', data: { name, status: 'finished', ms, ok } } satisfies AgentEvent,
      outcome: {
        result: { callId: call.id, name, content, isError: !ok },
        record: { name, ms },
      } satisfies CallOutcome,
    };
  };

  if (refusal) {
    yield { event: 'tool', data: { name, status: 'started' } };
    const done = finish(false, refusal.text, refusal.code);
    yield done.event;
    return done.outcome;
  }

  if (!tool) {
    yield { event: 'tool', data: { name, status: 'started' } };
    const available = (deps.tools ?? defaultTools).map((candidate) => candidate.name).join(', ');
    const done = finish(
      false,
      `There is no tool called "${name}". Use one of: ${available}.`,
      'UNKNOWN_TOOL',
    );
    yield done.event;
    return done.outcome;
  }

  const parsed = parseToolInput(tool, call.input);
  if (!parsed.ok) {
    yield { event: 'tool', data: { name, status: 'started' } };
    const done = finish(false, parsed.error, 'INVALID_INPUT');
    yield done.event;
    return done.outcome;
  }

  // The validated input is the model's query, page or expression: never document text.
  yield { event: 'tool', data: { name, status: 'started', input: parsed.input } };
  try {
    const output = await withTimeout(
      (toolSignal) =>
        tool.handler(parsed.input, {
          documentId: input.documentId,
          db: deps.db,
          logger: deps.logger,
          retrieval: deps.retrieval,
          signal: toolSignal,
        }),
      deps.toolTimeoutMs ?? TOOL_TIMEOUT_MS,
      signal,
    );
    const { ids, added } = input.sources.add(output.chunks ?? []);
    if (added.length > 0) yield { event: 'sources', data: added };
    const numbered = (output.chunks ?? []).map((chunk, i) => ({ ...chunk, id: ids[i]! }));
    const done = finish(true, formatToolResult(numbered, output.text));
    yield done.event;
    return done.outcome;
  } catch (err) {
    // The client is gone: stop the whole answer instead of telling the model.
    if (signal?.aborted) throw err;
    const { text, code } = errorText(err);
    if (code === 'FAILED') deps.logger.warn({ err, tool: name }, 'tool failed unexpectedly');
    const done = finish(false, text, code);
    yield done.event;
    return done.outcome;
  }
}

/**
 * The first search ran before the stream started: meta must come first, and a search that
 * fails must leave no empty conversation behind. It is reported now as the agent's first
 * search_document call, with its real duration, so the client sees every search.
 */
function* reportFirstSearch(
  deps: AgentDeps,
  input: AgentInput,
): Generator<AgentEvent, { numbered: NumberedChunk[]; record: ToolCallRecord }> {
  const { query, chunks, ms } = input.firstSearch;
  const name = searchDocument.name;
  yield { event: 'tool', data: { name, status: 'started', input: { query } } };
  const { ids, added } = input.sources.add(chunks);
  // Sent even when nothing matched, as in simple mode: the client always gets a list.
  yield { event: 'sources', data: added };
  yield { event: 'tool', data: { name, status: 'finished', ms, ok: true } };
  const inputBytes = JSON.stringify({ query }).length;
  deps.logger.info({ tool: name, inputBytes, ms, ok: true, firstSearch: true }, 'tool call');
  return {
    numbered: chunks.map((chunk, i) => ({ ...chunk, id: ids[i]! })),
    record: { name, ms },
  };
}

/**
 * An agent loop: the model sees the tools and either answers or asks for tool calls. Our
 * code checks each call, runs it and sends the result back, and the model goes on until
 * it answers. Every call costs time and tokens, and a confused model could ask for tools
 * forever, so the loop stops after maxSteps model calls with tools: one last call without
 * tools then writes the best answer it can, and our code adds a note that it may be
 * incomplete. Text is streamed to the client as soon as the model writes it.
 */
export async function* runAgent(
  deps: AgentDeps,
  input: AgentInput,
  signal?: AbortSignal,
): AsyncGenerator<AgentEvent, AgentResult> {
  const { llm } = deps;
  if (!llm.streamWithTools) throw new LlmError('This LLM client does not support tools');

  const first = yield* reportFirstSearch(deps, input);
  const messages: ToolMessage[] = [
    ...historyMessages(input.history),
    {
      role: 'user',
      content: buildAgentQuestion(input.question, input.firstSearch.query, first.numbered),
    },
  ];
  const definitions = toToolDefinitions(deps.tools ?? defaultTools);

  let answer = '';
  let usage: Usage = { inputTokens: 0, outputTokens: 0 };
  const toolCalls: ToolCallRecord[] = [first.record];
  // Calls that ran (or were checked and failed) count towards the limit; refused ones do not.
  let callsRun = 1;

  for (let step = 1; ; step++) {
    const limitReached = step > deps.maxSteps;
    const prompt: ToolPrompt = {
      system: agentSystemPrompt({ history: input.history.length > 0, limitReached }),
      // A copy: the list grows after this call, and the call should see it as it was.
      messages: [...messages],
      tools: definitions,
      toolChoice: limitReached ? 'none' : 'auto',
    };

    let turn: ModelTurn | undefined;
    let wroteThisStep = false;
    for await (const event of llm.streamWithTools(prompt, signal)) {
      if (event.type === 'end') {
        turn = event.turn;
        continue;
      }
      // Text from an earlier step (rare: models usually call tools silently) stays visible,
      // so the new text starts on its own paragraph.
      if (!wroteThisStep && answer !== '') {
        answer += '\n\n';
        yield { event: 'token', data: { text: '\n\n' } };
      }
      wroteThisStep = true;
      answer += event.text;
      yield { event: 'token', data: { text: event.text } };
    }
    if (!turn) throw new LlmError('The model stream ended without a result');
    usage = addUsage(usage, turn.usage);

    const calls = turn.content.filter(
      (block): block is ToolCallBlock => block.type === 'tool_call',
    );
    if (turn.stopReason !== 'tool_call' || calls.length === 0 || limitReached) {
      if (limitReached) {
        deps.logger.warn(
          { maxSteps: deps.maxSteps, toolCalls: toolCalls.length },
          'agent stopped at the step limit',
        );
        const note = `${answer.trim() === '' ? '' : '\n\n'}${stepLimitNote(deps.maxSteps)}`;
        answer += note;
        yield { event: 'token', data: { text: note } };
      }
      return { answer, usage, toolCalls, steps: step };
    }

    messages.push({ role: 'assistant', content: turn.content });
    const results: ToolResult[] = [];
    // One after the other, so the citation numbers follow the order of the calls.
    for (const [i, call] of calls.entries()) {
      const refusal =
        i >= MAX_TOOL_CALLS_PER_TURN
          ? TOO_MANY_AT_ONCE
          : callsRun >= MAX_TOOL_CALLS_PER_ANSWER
            ? TOO_MANY_IN_ANSWER
            : undefined;
      if (!refusal) callsRun += 1;
      const { result, record } = yield* runToolCall(call, deps, input, signal, refusal);
      results.push(result);
      toolCalls.push(record);
    }
    messages.push({ role: 'tool', results });
  }
}
