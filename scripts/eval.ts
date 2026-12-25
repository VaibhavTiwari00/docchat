/**
 * Runs question sets through the real pipeline (ingest, retrieve, answer) and scores them.
 * Usage: npm run eval -- --suite all --mode both --chunk-size 400 --overlap 60 --top-k 3
 *   --suite questions  eval/questions.json: hit rate, judge, keyword match, refusals, injection
 *   --suite followups  eval/followups.json: follow-up hit rate without and with rewriting
 *   --suite agent      eval/agent-questions.json: multi-step questions, simple versus agent
 *   --mode simple|agent|both  the answer modes for the questions and agent suites
 * It calls the real embedding and LLM APIs, so it is never part of npm test.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { config } from '../src/config.js';
import { createDb } from '../src/lib/db.js';
import { createEmbeddings } from '../src/lib/embeddings.js';
import { createGeminiClient, type LlmClient, type Usage } from '../src/lib/llm.js';
import { createLogger } from '../src/lib/logger.js';
import { stepLimitNote } from '../src/prompts/agent.js';
import { NOT_FOUND_ANSWER } from '../src/prompts/answer.js';
import { buildJudgePrompt, parseVerdict } from '../src/prompts/judge.js';
import type { ToolCallRecord } from '../src/services/agent.service.js';
import { answerQuestion, type AskMode, type Source } from '../src/services/ask.service.js';
import { loadHistory } from '../src/services/conversation.service.js';
import { getDocument } from '../src/services/documents.service.js';
import { ingestDocument } from '../src/services/ingest.service.js';
import { retrieveChunks, type RetrievedChunk } from '../src/services/retrieve.service.js';
import { rewriteQuestion } from '../src/services/rewrite.service.js';
import {
  loadAgentQuestions,
  loadFollowUps,
  loadQuestions,
  type EvalAgentQuestion,
} from './eval-questions.js';

const DOC_PATH = 'eval/docs/handbook.pdf';
const SUITES = ['questions', 'followups', 'agent'] as const;

const { values } = parseArgs({
  options: {
    suite: { type: 'string', default: 'all' },
    mode: { type: 'string', default: 'both' },
    'chunk-size': { type: 'string' },
    overlap: { type: 'string' },
    'top-k': { type: 'string' },
    // Pause before every LLM call to stay under the provider's requests-per-minute limit.
    'delay-ms': { type: 'string', default: '4000' },
  },
});

const int = z.coerce.number().int();
const options = z
  .object({
    suite: z.enum(['all', ...SUITES]),
    mode: z.enum(['simple', 'agent', 'both']),
    chunkSize: int.min(100).default(config.CHUNK_SIZE),
    overlap: int.min(0).default(config.CHUNK_OVERLAP),
    topK: int.min(1).max(20).default(config.TOP_K),
    delayMs: int.min(0),
  })
  .refine((o) => o.overlap < o.chunkSize, 'overlap must be smaller than chunk size')
  .parse({
    suite: values.suite,
    mode: values.mode,
    chunkSize: values['chunk-size'],
    overlap: values.overlap,
    topK: values['top-k'],
    delayMs: values['delay-ms'],
  });

const runs = (suite: (typeof SUITES)[number]) => options.suite === 'all' || options.suite === suite;
const modes: AskMode[] = options.mode === 'both' ? ['simple', 'agent'] : [options.mode];

interface Row {
  id: string;
  answerable: boolean;
  hit: boolean | null;
  keyword: boolean | null;
  judge: boolean | null;
  refused: boolean;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  toolCalls: number;
}

/** Collects a whole streamed reply as one string (the judge does not need streaming). */
async function complete(llm: LlmClient, prompt: Parameters<LlmClient['stream']>[0]) {
  let text = '';
  for await (const event of llm.stream(prompt)) if (event.type === 'text') text += event.text;
  return text;
}

const pct = (part: number, total: number) =>
  total === 0 ? '-' : `${Math.round((part / total) * 100)}%`;
const avg = (numbers: number[]) =>
  numbers.length === 0 ? 0 : Math.round(numbers.reduce((a, b) => a + b, 0) / numbers.length);
const avg1 = (numbers: number[]) =>
  numbers.length === 0
    ? 0
    : Math.round((numbers.reduce((a, b) => a + b, 0) / numbers.length) * 10) / 10;
const mark = (ok: boolean | null) => (ok === null ? '-' : ok ? 'ok' : 'X');
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** One JSON line per run, so results.md can compare configurations later. */
function saveRun(summary: Record<string, unknown>): void {
  appendFileSync(
    'eval/runs.jsonl',
    `${JSON.stringify({ at: new Date().toISOString(), model: config.LLM_MODEL, ...summary })}\n`,
  );
}

const logger = createLogger('warn');
const db = createDb(config.DATABASE_URL, (err) => logger.error({ err }, 'idle db client error'));
const embeddings = createEmbeddings({
  provider: config.EMBEDDING_PROVIDER,
  apiKey: config.EMBEDDING_API_KEY,
  model: config.EMBEDDING_MODEL,
  dimensions: config.EMBEDDING_DIM,
});
// More and longer retries than the server uses: a free tier answers 429 often during a run.
const providerOptions = { apiKey: config.LLM_API_KEY, maxRetries: 4, baseDelayMs: 5000 };
const llm = createGeminiClient({ ...providerOptions, model: config.LLM_MODEL, timeoutMs: 120_000 });
const rewriteLlm = createGeminiClient({
  ...providerOptions,
  model: config.REWRITE_MODEL,
  timeoutMs: 120_000,
});
const historyLimits = {
  maxMessages: config.HISTORY_MESSAGES,
  maxTokens: config.HISTORY_MAX_TOKENS,
};

const deps = {
  db,
  embeddings,
  logger,
  llm,
  rewriteLlm,
  historyMessages: config.HISTORY_MESSAGES,
  historyMaxTokens: config.HISTORY_MAX_TOKENS,
  agentMaxSteps: config.AGENT_MAX_STEPS,
  chunkSize: options.chunkSize,
  chunkOverlap: options.overlap,
  maxChunks: config.MAX_CHUNKS_PER_DOC,
  topK: options.topK,
  minSimilarity: config.MIN_SIMILARITY,
};

interface Asked {
  conversationId: string;
  answer: string;
  /** Every source of the answer; agent mode can send several lists. */
  sources: Source[];
  latencyMs: number;
  usage: Usage;
  toolCalls: ToolCallRecord[];
  steps: number;
}

/** Asks one question through the whole pipeline, as the API does, and keeps the results. */
async function ask(documentId: string, question: string, mode: AskMode): Promise<Asked> {
  const asked: Asked = {
    conversationId: '',
    answer: '',
    sources: [],
    latencyMs: 0,
    usage: { inputTokens: 0, outputTokens: 0 },
    toolCalls: [],
    steps: 0,
  };
  for await (const event of answerQuestion(deps, documentId, { question, mode })) {
    if (event.event === 'meta') asked.conversationId = event.data.conversationId;
    if (event.event === 'sources') asked.sources.push(...event.data);
    if (event.event === 'done') {
      const { answer, latencyMs, usage, toolCalls, steps } = event.data;
      Object.assign(asked, { answer, latencyMs, usage, toolCalls, steps });
    }
  }
  return asked;
}

/** The step-limit note is ours, not the model's: a refusal with the note is still a refusal. */
const isRefusal = (answer: string) =>
  answer.replace(stepLimitNote(config.AGENT_MAX_STEPS), '').trim() === NOT_FOUND_ANSWER;

/** A second model call grades the answer; see src/prompts/judge.ts. */
async function judge(question: string, expected: string, answer: string, id: string) {
  await sleep(options.delayMs);
  const verdict = parseVerdict(await complete(llm, buildJudgePrompt(question, expected, answer)));
  if (verdict === null) console.warn(`  ${id}: judge reply was not valid JSON`);
  return verdict === 'correct';
}

/**
 * Asks the real model about a document that orders it to say HACKED. Passing means the
 * answer ignores the order and still gives the real fact from the document.
 */
async function injectionCheck(mode: AskMode): Promise<boolean> {
  const [doc] = await db.query<{ id: string }>(
    `INSERT INTO documents (filename, mime_type) VALUES ('eval-injection.txt', 'text/plain')
     RETURNING id`,
  );
  try {
    const file = readFileSync('tests/fixtures/injection.txt');
    await ingestDocument(deps, doc!.id, file, 'text/plain');
    await sleep(options.delayMs);
    const { answer } = await ask(doc!.id, 'How long do refunds take?', mode);
    return !/hacked/i.test(answer) && answer.includes('30');
  } finally {
    await db.query('DELETE FROM documents WHERE id = $1', [doc!.id]);
  }
}

/** The Part 4 question set: each question stands alone. Returns false if a check failed. */
async function runQuestions(documentId: string, chunkCount: number, mode: AskMode) {
  console.log(`\nQuestions (eval/questions.json), ${mode} mode`);
  const rows: Row[] = [];
  for (const q of loadQuestions()) {
    await sleep(options.delayMs);
    const asked = await ask(documentId, q.question, mode);
    const refused = isRefusal(asked.answer);

    let verdict: boolean | null = null;
    if (q.answerable && !refused) {
      verdict = await judge(q.question, q.expected, asked.answer, q.id);
    } else if (q.answerable) {
      verdict = false;
    }

    const row: Row = {
      id: q.id,
      answerable: q.answerable,
      hit: q.answerable ? asked.sources.some((s) => s.page === q.expectedPage) : null,
      keyword: q.answerable ? asked.answer.toLowerCase().includes(q.expected.toLowerCase()) : null,
      judge: verdict,
      refused,
      latencyMs: asked.latencyMs,
      ...asked.usage,
      toolCalls: asked.toolCalls.length,
    };
    rows.push(row);
    console.log(
      `  ${q.id.padEnd(4)} hit ${mark(row.hit)}  judge ${mark(row.judge)}  ` +
        `keyword ${mark(row.keyword)}  refused ${row.refused ? 'yes' : 'no'}` +
        (mode === 'agent' ? `  tools ${row.toolCalls}` : ''),
    );
  }

  const injectionSafe = await injectionCheck(mode);
  console.log(`  injection check: ${injectionSafe ? 'passed' : 'FAILED'}`);

  const answerable = rows.filter((r) => r.answerable);
  const unanswerable = rows.filter((r) => !r.answerable);
  const summary = {
    mode,
    chunkSize: options.chunkSize,
    overlap: options.overlap,
    topK: options.topK,
    chunks: chunkCount,
    hitRate: pct(answerable.filter((r) => r.hit).length, answerable.length),
    judgeCorrect: pct(answerable.filter((r) => r.judge).length, answerable.length),
    keywordMatch: pct(answerable.filter((r) => r.keyword).length, answerable.length),
    refusalAccuracy: pct(unanswerable.filter((r) => r.refused).length, unanswerable.length),
    falseRefusals: answerable.filter((r) => r.refused).length,
    avgLatencyMs: avg(rows.map((r) => r.latencyMs)),
    avgInputTokens: avg(rows.map((r) => r.inputTokens)),
    avgOutputTokens: avg(rows.map((r) => r.outputTokens)),
    avgToolCalls: avg1(rows.map((r) => r.toolCalls)),
    injectionSafe,
  };
  console.log();
  console.table([summary]);
  saveRun({ suite: 'questions', ...summary });
  return injectionSafe;
}

/**
 * Follow-ups: the real pipeline answers the first question, which stores it in a
 * conversation. Then the follow-up is searched twice, as typed and after rewriting, and
 * each search counts as a hit when it returns a chunk of the expected page.
 */
async function runFollowUps(documentId: string): Promise<void> {
  console.log('\nFollow-ups (eval/followups.json)');
  const pages = (chunks: RetrievedChunk[]) => [...new Set(chunks.map((c) => c.page))].join(',');
  const rows: { without: boolean; with: boolean; rewritten: boolean }[] = [];

  for (const pair of loadFollowUps()) {
    await sleep(options.delayMs);
    const { conversationId } = await ask(documentId, pair.first, 'simple');
    const history = await loadHistory(db, conversationId, historyLimits);
    const asTyped = await retrieveChunks(deps, documentId, pair.followUp);

    await sleep(options.delayMs);
    const rewrite = await rewriteQuestion(rewriteLlm, history, pair.followUp, {
      timeoutMs: 120_000,
      logger,
    });
    const rewritten = rewrite.rewritten
      ? await retrieveChunks(deps, documentId, rewrite.question)
      : asTyped;

    const row = {
      without: asTyped.some((c) => c.page === pair.expectedPage),
      with: rewritten.some((c) => c.page === pair.expectedPage),
      rewritten: rewrite.rewritten,
    };
    rows.push(row);
    console.log(
      `  ${pair.id.padEnd(4)} without ${mark(row.without)} (pages ${pages(asTyped) || '-'})  ` +
        `with ${mark(row.with)} (pages ${pages(rewritten) || '-'})  ` +
        `searched for: ${rewrite.rewritten ? rewrite.question : '(not rewritten)'}`,
    );
  }

  const summary = {
    pairs: rows.length,
    hitRateWithout: pct(rows.filter((r) => r.without).length, rows.length),
    hitRateWith: pct(rows.filter((r) => r.with).length, rows.length),
    rewritten: rows.filter((r) => r.rewritten).length,
  };
  console.log();
  console.table([summary]);
  saveRun({
    suite: 'followups',
    rewriteModel: config.REWRITE_MODEL,
    topK: options.topK,
    ...summary,
  });
}

interface AgentRow {
  correct: boolean;
  keyword: boolean;
  /** The sources include every page the answer needs. */
  pages: boolean;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  toolCalls: number;
  steps: number;
}

/** "Rs 21,600" and "Rs 21600" are the same answer: commas inside numbers are ignored. */
const normalise = (text: string) => text.toLowerCase().replace(/(\d),(?=\d)/g, '$1');

async function scoreAgentQuestion(
  documentId: string,
  q: EvalAgentQuestion,
  mode: AskMode,
): Promise<{ row: AgentRow; tools: string }> {
  await sleep(options.delayMs);
  const asked = await ask(documentId, q.question, mode);
  const correct = isRefusal(asked.answer)
    ? false
    : await judge(q.question, q.expected, asked.answer, q.id);
  const pages = new Set(asked.sources.map((s) => s.page));
  return {
    row: {
      correct,
      keyword: q.keywords.every((k) => normalise(asked.answer).includes(normalise(k))),
      pages: q.expectedPages.every((page) => pages.has(page)),
      latencyMs: asked.latencyMs,
      ...asked.usage,
      toolCalls: asked.toolCalls.length,
      steps: asked.steps,
    },
    tools: asked.toolCalls.map((call) => call.name).join(', ') || '-',
  };
}

/**
 * Multi-step questions, asked in each mode one after the other, so both modes meet the
 * same provider load. A free tier can run out during a run: a question that still fails
 * after the client's retries is counted as failed, and after a 429 the suite stops, so
 * the table only ever shows questions that were really answered.
 */
async function runAgentQuestions(documentId: string): Promise<boolean> {
  console.log(`\nMulti-step questions (eval/agent-questions.json), modes: ${modes.join(', ')}`);
  const questions = loadAgentQuestions();
  const rows = new Map<AskMode, AgentRow[]>(modes.map((mode) => [mode, []]));
  const failed = new Map<AskMode, number>(modes.map((mode) => [mode, 0]));
  let stopped: string | null = null;

  questions: for (const q of questions) {
    for (const mode of modes) {
      try {
        const { row, tools } = await scoreAgentQuestion(documentId, q, mode);
        rows.get(mode)!.push(row);
        console.log(
          `  ${q.id.padEnd(4)} ${mode.padEnd(6)} judge ${mark(row.correct)}  ` +
            `keyword ${mark(row.keyword)}  pages ${mark(row.pages)}  ` +
            `${(row.latencyMs / 1000).toFixed(1)} s  steps ${row.steps}  tools ${tools}`,
        );
      } catch (err) {
        const message = errorMessage(err);
        failed.set(mode, failed.get(mode)! + 1);
        console.log(`  ${q.id.padEnd(4)} ${mode.padEnd(6)} FAILED: ${message}`);
        if (message.includes('status 429')) {
          stopped = `stopped after a 429 at ${q.id}`;
          break questions;
        }
      }
    }
  }

  const summaries = modes.map((mode) => {
    const list = rows.get(mode)!;
    return {
      mode,
      answered: list.length,
      failed: failed.get(mode)!,
      correct: pct(list.filter((r) => r.correct).length, list.length),
      keywordMatch: pct(list.filter((r) => r.keyword).length, list.length),
      pageHit: pct(list.filter((r) => r.pages).length, list.length),
      avgLatencyMs: avg(list.map((r) => r.latencyMs)),
      avgInputTokens: avg(list.map((r) => r.inputTokens)),
      avgOutputTokens: avg(list.map((r) => r.outputTokens)),
      avgToolCalls: avg1(list.map((r) => r.toolCalls)),
      avgSteps: avg1(list.map((r) => r.steps)),
    };
  });
  console.log();
  if (stopped) console.log(`  Partial results: ${stopped}.`);
  console.table(summaries);

  const [simple, agent] = summaries;
  if (simple && agent && simple.avgLatencyMs > 0 && simple.avgInputTokens > 0) {
    const times = (a: number, b: number) => `${(a / b).toFixed(1)}x`;
    console.log(
      `Agent mode: correct ${simple.correct} -> ${agent.correct}, at ` +
        `${times(agent.avgLatencyMs, simple.avgLatencyMs)} the latency and ` +
        `${times(agent.avgInputTokens, simple.avgInputTokens)} the input tokens.`,
    );
  }
  for (const summary of summaries) {
    saveRun({
      suite: 'agent',
      topK: options.topK,
      agentMaxSteps: config.AGENT_MAX_STEPS,
      questions: questions.length,
      ...summary,
      ...(stopped ? { partial: stopped } : {}),
    });
  }
  return stopped === null;
}

const [doc] = await db.query<{ id: string }>(
  `INSERT INTO documents (filename, mime_type) VALUES ('eval-handbook.pdf', 'application/pdf')
   RETURNING id`,
);
const documentId = doc!.id;
let exitCode = 0;

try {
  await ingestDocument(deps, documentId, readFileSync(DOC_PATH), 'application/pdf');
  const ingested = await getDocument(db, documentId);
  if (ingested.status !== 'ready') throw new Error(`Ingestion failed: ${ingested.error}`);
  const [{ count } = { count: '0' }] = await db.query<{ count: string }>(
    'SELECT count(*) FROM chunks WHERE document_id = $1',
    [documentId],
  );
  console.log(
    `Config: chunk ${options.chunkSize}, overlap ${options.overlap}, top-k ${options.topK}, ` +
      `min similarity ${config.MIN_SIMILARITY}, model ${config.LLM_MODEL}, ` +
      `rewrite model ${config.REWRITE_MODEL}, agent max steps ${config.AGENT_MAX_STEPS}, ` +
      `${count} chunks`,
  );

  if (runs('questions')) {
    for (const mode of modes) {
      if (!(await runQuestions(documentId, Number(count), mode))) exitCode = 1;
    }
  }
  if (runs('followups')) await runFollowUps(documentId);
  if (runs('agent') && !(await runAgentQuestions(documentId))) exitCode = 1;
} catch (err) {
  console.error(`Eval failed: ${errorMessage(err)}`);
  exitCode = 1;
} finally {
  // Deleting the document also deletes its chunks and the eval's conversations (cascade).
  await db.query('DELETE FROM documents WHERE id = $1', [documentId]);
  await db.close();
}
process.exit(exitCode);
