import { AppError } from '../lib/errors.js';
import type { LlmClient, Usage } from '../lib/llm.js';
import type { Logger } from '../lib/logger.js';
import { buildPrompt, NOT_FOUND_ANSWER, type ChatMessage } from '../prompts/answer.js';
import type { Tool } from '../tools/index.js';
import { runAgent, type ToolCallRecord, type ToolEventData } from './agent.service.js';
import {
  assertConversation,
  createConversation,
  loadHistory,
  saveExchange,
} from './conversation.service.js';
import { getDocument } from './documents.service.js';
import { retrieveChunks, type RetrievedChunk, type RetrieveDeps } from './retrieve.service.js';
import { rewriteQuestion } from './rewrite.service.js';
import { SourceList, type Source } from './sources.js';

export type { Source } from './sources.js';

/** simple: one search and one answer (Part 3). agent: the model may call tools first. */
export type AskMode = 'simple' | 'agent';

export interface AskDeps extends RetrieveDeps {
  llm: LlmClient;
  logger: Logger;
  /** The model that rewrites follow-ups; the answer model when not given. */
  rewriteLlm?: LlmClient;
  /** Part 6 settings. Optional with the .env.example defaults, so older callers keep working. */
  historyMessages?: number;
  historyMaxTokens?: number;
  agentMaxSteps?: number;
  defaultMode?: AskMode;
  /** For tests: a shorter tool timeout and other tools than the real ones. */
  toolTimeoutMs?: number;
  tools?: readonly Tool[];
}

export interface AskInput {
  question: string;
  /** Continue this conversation; a new one is created when it is missing. */
  conversationId?: string;
  mode?: AskMode;
}

export interface AskOptions {
  signal?: AbortSignal;
  /** The request's logger, so log lines carry the request id. */
  logger?: Logger;
}

export interface MetaData {
  conversationId: string;
  /** The standalone question used for the search, or null when the question was used as is. */
  rewrittenQuestion: string | null;
}

export interface DoneData {
  answer: string;
  usage: Usage;
  latencyMs: number;
  /** Each tool the agent ran and how long it took; empty in simple mode. */
  toolCalls: ToolCallRecord[];
  /** Model calls for the answer; 1 in simple mode. */
  steps: number;
}

export type AskEvent =
  | { event: 'meta'; data: MetaData }
  | { event: 'sources'; data: Source[] }
  | { event: 'tool'; data: ToolEventData }
  | { event: 'token'; data: { text: string } }
  | { event: 'done'; data: DoneData };

interface AnswerResult {
  answer: string;
  usage: Usage;
  toolCalls: ToolCallRecord[];
  steps: number;
}

const noUsage = (): Usage => ({ inputTokens: 0, outputTokens: 0 });

const addUsage = (a: Usage, b: Usage): Usage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
});

// The same defaults as HISTORY_MESSAGES and HISTORY_MAX_TOKENS in src/config.ts.
const HISTORY_DEFAULTS = { maxMessages: 6, maxTokens: 1000 };

async function loadConversation(deps: AskDeps, documentId: string, conversationId: string) {
  await assertConversation(deps.db, documentId, conversationId);
  return loadHistory(deps.db, conversationId, {
    maxMessages: deps.historyMessages ?? HISTORY_DEFAULTS.maxMessages,
    maxTokens: deps.historyMaxTokens ?? HISTORY_DEFAULTS.maxTokens,
  });
}

/** Part 3 behaviour: one search, one model call, the answer streamed as it is written. */
async function* answerSimply(
  llm: LlmClient,
  question: string,
  chunks: RetrievedChunk[],
  history: ChatMessage[],
  signal?: AbortSignal,
): AsyncGenerator<AskEvent, AnswerResult> {
  // Nothing is close enough: answering anyway would mean guessing, so skip the model.
  if (chunks.length === 0) {
    yield { event: 'token', data: { text: NOT_FOUND_ANSWER } };
    return { answer: NOT_FOUND_ANSWER, usage: noUsage(), toolCalls: [], steps: 1 };
  }

  let answer = '';
  let usage = noUsage();
  for await (const event of llm.stream(buildPrompt(question, chunks, history), signal)) {
    if (event.type === 'usage') {
      usage = event.usage;
      continue;
    }
    answer += event.text;
    yield { event: 'token', data: { text: event.text } };
  }
  return { answer, usage, toolCalls: [], steps: 1 };
}

/**
 * Yields the answer as events: meta first, then sources, tokens and done.
 * Everything that can fail before the first event (unknown document or conversation, not
 * ready, embeddings down) throws before anything is sent, so the client gets a normal JSON
 * error. The question and its answer are saved together, and only when the answer is
 * complete, so a failed or stopped answer leaves no half exchange in the history.
 */
export async function* answerQuestion(
  deps: AskDeps,
  documentId: string,
  input: AskInput,
  options: AskOptions = {},
): AsyncGenerator<AskEvent> {
  const started = Date.now();
  const { signal } = options;
  const logger = options.logger ?? deps.logger;
  const mode = input.mode ?? deps.defaultMode ?? 'simple';
  const document = await getDocument(deps.db, documentId);
  if (document.status !== 'ready') {
    throw new AppError(409, 'DOCUMENT_NOT_READY', `Document is ${document.status}, not ready`);
  }
  if (mode === 'agent' && !deps.llm.streamWithTools) {
    throw new AppError(501, 'AGENT_UNAVAILABLE', 'Agent mode is not available on this server');
  }

  const history = input.conversationId
    ? await loadConversation(deps, documentId, input.conversationId)
    : [];
  const rewrite = await rewriteQuestion(deps.rewriteLlm ?? deps.llm, history, input.question, {
    signal,
    logger,
  });
  // The rewritten question is only for the search; the model answers the user's own words.
  // Agent mode starts with the same search, so it is never worse at finding the text.
  const searchStarted = Date.now();
  const chunks = await retrieveChunks(deps, documentId, rewrite.question);
  const searchMs = Date.now() - searchStarted;
  // Created only now, so a request that failed above leaves no empty conversation behind.
  const conversationId = input.conversationId ?? (await createConversation(deps.db, documentId));

  yield {
    event: 'meta',
    data: { conversationId, rewrittenQuestion: rewrite.rewritten ? rewrite.question : null },
  };
  const sources = new SourceList();

  let result: AnswerResult;
  if (mode === 'agent') {
    // runAgent reports the first search as its first tool call and sends its sources.
    result = yield* runAgent(
      {
        llm: deps.llm,
        db: deps.db,
        logger,
        retrieval: deps,
        maxSteps: deps.agentMaxSteps ?? 5,
        toolTimeoutMs: deps.toolTimeoutMs,
        tools: deps.tools,
      },
      {
        documentId,
        question: input.question,
        history,
        firstSearch: { query: rewrite.question, chunks, ms: searchMs },
        sources,
      },
      signal,
    );
  } else {
    yield { event: 'sources', data: sources.add(chunks).added };
    result = yield* answerSimply(deps.llm, input.question, chunks, history, signal);
  }

  // The client left before the end: it never got the whole answer, so nothing is saved.
  if (signal?.aborted) return;
  await saveExchange(deps.db, conversationId, input.question, result.answer, sources.items);
  yield {
    event: 'done',
    data: {
      answer: result.answer,
      usage: addUsage(rewrite.usage, result.usage),
      latencyMs: Date.now() - started,
      toolCalls: result.toolCalls,
      steps: result.steps,
    },
  };
}
