import { AppError } from '../lib/errors.js';
import type { LlmClient, Usage } from '../lib/llm.js';
import { buildPrompt } from '../prompts/answer.js';
import { getDocument } from './documents.service.js';
import { retrieveChunks, type RetrieveDeps } from './retrieve.service.js';

export interface AskDeps extends RetrieveDeps {
  llm: LlmClient;
}

export interface Source {
  chunkId: string;
  page: number;
  snippet: string;
  score: number;
}

export interface DoneData {
  answer: string;
  usage: Usage;
  latencyMs: number;
}

export type AskEvent =
  | { event: 'sources'; data: Source[] }
  | { event: 'token'; data: { text: string } }
  | { event: 'done'; data: DoneData };

export const NOT_FOUND_ANSWER = "I couldn't find this in the document.";

/**
 * Yields the answer as events: sources first, then tokens, then done.
 * Everything that can fail before the first event (unknown document, not ready,
 * embeddings down) throws before anything is sent, so the client gets a normal JSON error.
 */
export async function* answerQuestion(
  deps: AskDeps,
  documentId: string,
  question: string,
  signal?: AbortSignal,
): AsyncGenerator<AskEvent> {
  const started = Date.now();
  const document = await getDocument(deps.db, documentId);
  if (document.status !== 'ready') {
    throw new AppError(409, 'DOCUMENT_NOT_READY', `Document is ${document.status}, not ready`);
  }

  const chunks = await retrieveChunks(deps, documentId, question);
  yield {
    event: 'sources',
    data: chunks.map(({ id, page, content, score }) => ({
      chunkId: id,
      page,
      snippet: content.slice(0, 200),
      score,
    })),
  };

  // Nothing is close enough: answering anyway would mean guessing, so skip the model.
  if (chunks.length === 0) {
    yield { event: 'token', data: { text: NOT_FOUND_ANSWER } };
    const usage = { inputTokens: 0, outputTokens: 0 };
    yield {
      event: 'done',
      data: { answer: NOT_FOUND_ANSWER, usage, latencyMs: Date.now() - started },
    };
    return;
  }

  let answer = '';
  let usage: Usage = { inputTokens: 0, outputTokens: 0 };
  for await (const event of deps.llm.stream(buildPrompt(question, chunks), signal)) {
    if (event.type === 'usage') {
      usage = event.usage;
      continue;
    }
    answer += event.text;
    yield { event: 'token', data: { text: event.text } };
  }
  yield { event: 'done', data: { answer, usage, latencyMs: Date.now() - started } };
}
