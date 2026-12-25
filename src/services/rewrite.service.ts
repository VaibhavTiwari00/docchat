import type { LlmClient, Usage } from '../lib/llm.js';
import type { Logger } from '../lib/logger.js';
import type { ChatMessage } from '../prompts/answer.js';
import { buildRewritePrompt, parseRewrite } from '../prompts/rewrite.js';

/** A rewrite is a small extra step: if it takes longer than this, search with the original. */
export const REWRITE_TIMEOUT_MS = 8000;

export interface RewriteResult {
  /** The question to search with: the rewrite, or the original when there is none. */
  question: string;
  /** True only when the model produced a different, usable question. */
  rewritten: boolean;
  usage: Usage;
}

export interface RewriteOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  logger?: Logger;
}

const noUsage = (): Usage => ({ inputTokens: 0, outputTokens: 0 });

/** Compares questions without case, spacing or a final question mark. */
const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\s?.!]+$/, '')
    .trim();

/** Rejects as soon as the signal aborts, even if the work itself ignores the signal. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

async function complete(
  llm: LlmClient,
  history: ChatMessage[],
  question: string,
  signal: AbortSignal,
) {
  let reply = '';
  let usage = noUsage();
  for await (const event of llm.stream(buildRewritePrompt(history, question), signal)) {
    if (event.type === 'text') reply += event.text;
    else usage = event.usage;
  }
  return { reply, usage };
}

/**
 * Query rewriting: turns a follow-up into a standalone question for the search. Without
 * history there is nothing to resolve, so the model is not called. The rewrite is only an
 * aid: when it fails, times out or returns something unusable, we search with the
 * original question, and the user still gets an answer.
 */
export async function rewriteQuestion(
  llm: LlmClient,
  history: ChatMessage[],
  question: string,
  options: RewriteOptions = {},
): Promise<RewriteResult> {
  const original: RewriteResult = { question, rewritten: false, usage: noUsage() };
  if (history.length === 0) return original;

  const timeout = AbortSignal.timeout(options.timeoutMs ?? REWRITE_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  try {
    const { reply, usage } = await untilAborted(complete(llm, history, question, signal), signal);
    const rewrite = parseRewrite(reply);
    if (!rewrite) {
      options.logger?.warn({ replyLength: reply.length }, 'question rewrite unusable');
      return { ...original, usage };
    }
    const changed = normalize(rewrite) !== normalize(question);
    return { question: changed ? rewrite : question, rewritten: changed, usage };
  } catch (err) {
    // Only the error's name: the message of a provider error is not needed here.
    const reason = timeout.aborted ? 'timeout' : err instanceof Error ? err.name : 'unknown';
    options.logger?.warn({ reason }, 'question rewrite failed, searching with the original');
    return original;
  }
}
