import { z } from 'zod';
import { env } from '../../lib/env';
import {
  askModeSchema,
  type AskEvent,
  type DocumentInfo,
  type Source,
  type StoredMessage,
  type ToolCall,
  type ToolInput,
} from '../types';

/**
 * A fake DocChat API that runs in the browser, so the app can be built, tested and shown
 * without the backend or any paid AI service. It returns real Response objects with the
 * API's status codes and error bodies, and streams answers as server-sent events cut into
 * random pieces of bytes. The code that reads the stream therefore meets chunk boundaries
 * anywhere, even inside a multi-byte character, just as on a real network.
 *
 * Magic words trigger the unhappy paths (listed in web/README.md):
 * file names "fail" and "ratelimit"; questions "unknown", "slow", "fail", "interrupt",
 * "unavailable", "ratelimit" and "xss"; and in agent mode "toolfail", where one tool call
 * fails before the agent recovers.
 */

export interface MockOptions {
  /** Upload limit in bytes, as the API's MAX_UPLOAD_MB. */
  maxUploadBytes: number;
  /** Wait before every response, like a network round trip. */
  networkDelayMs?: number;
  /** How long a new document stays "processing". */
  processingMs?: number;
  /** Pause between two streamed tokens. */
  tokenDelayMs?: number;
  /** Keeps documents and conversations across page reloads; memory only when left out. */
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
}

const NOT_FOUND_ANSWER = "I couldn't find this in the document.";
const STATE_KEY = 'docchat.mock.v1';
const PDF_PAGES = 12;

/** A passage of the fictional handbook that every mock document "contains". */
interface Passage {
  page: number;
  /** Lower-case word stems that make a question match this passage. */
  keywords: string[];
  snippet: string;
  /** The answer sentence this passage supports, without its citation. */
  claim: string;
}

const PASSAGES: Passage[] = [
  {
    page: 1,
    keywords: ['about', 'summar', 'overview', 'cover', 'topic'],
    snippet:
      'Nimbus Robotics Employee Handbook, version 4.2. This handbook explains how we work: working hours and leave, travel and expenses, equipment, and security.',
    claim:
      'This is the **Nimbus Robotics Employee Handbook, version 4.2**. It covers working hours and leave, travel and expenses, equipment and security',
  },
  {
    page: 3,
    keywords: ['version', 'effective', 'effect', 'date', 'replace'],
    snippet:
      'Version 4.2 takes effect on 1 April 2026 and replaces version 4.1 in full. Where a team guide disagrees with this handbook, the handbook applies.',
    claim: 'Version 4.2 takes effect on **1 April 2026** and replaces version 4.1 in full',
  },
  {
    page: 5,
    keywords: ['hour', 'core', 'schedule', 'timing', 'flexible', 'week'],
    snippet:
      'Core hours are 11:00 to 16:00 IST. Outside core hours, people choose when they work, as long as they log 40 hours a week.',
    claim:
      'Core hours are **11:00 to 16:00 IST**; outside them you choose your hours, as long as you log 40 hours a week',
  },
  {
    page: 7,
    keywords: ['hotel', 'travel', 'stay', 'reimburs', 'expense', 'metro', 'night', 'cost'],
    snippet:
      'Hotel stays are reimbursed up to Rs 4,500 per night in metro cities and Rs 3,000 per night elsewhere. Every claim needs an itemised receipt.',
    claim:
      'Hotel stays are reimbursed up to **Rs 4,500 per night** in metro cities and **Rs 3,000** elsewhere, with an itemised receipt',
  },
  {
    page: 8,
    keywords: ['leave', 'holiday', 'vacation', 'day off', 'days off', 'carry'],
    snippet:
      'Employees earn 1.75 days of paid leave per month, up to 21 days a year. Up to 10 unused days carry over into the next calendar year.',
    claim:
      'You earn **1.75 days of paid leave a month** (21 a year), and up to 10 unused days carry over',
  },
  {
    page: 11,
    keywords: ['laptop', 'lost', 'security', 'badge', 'encrypt', 'device', 'deadline'],
    snippet:
      'Report a lost laptop or badge to the security desk within 24 hours. Laptops use full-disk encryption and lock after 5 minutes idle.',
    claim:
      'A lost laptop or badge must be reported to the security desk **within 24 hours**; laptops are encrypted and lock after 5 idle minutes',
  },
];

const XSS_ANSWER =
  'This answer tries to inject markup: <img src="x" onerror="alert(1)"> <script>alert("xss")</script> and a [link that runs code](javascript:alert(1)). None of it may run or render as HTML [1].';

interface MockDocument {
  id: string;
  filename: string;
  pages: number;
  readyAt: number;
  fails: boolean;
}

interface MockConversation {
  documentId: string;
  messages: StoredMessage[];
}

interface MockState {
  documents: Map<string, MockDocument>;
  conversations: Map<string, MockConversation>;
}

/** A tool call the mock agent will make, with the tools and inputs of the real API. */
interface PlannedTool {
  name: 'search_document' | 'get_page' | 'calculate';
  input: ToolInput;
  ms: number;
  ok: boolean;
}

const askBodySchema = z.object({
  question: z.string().trim().min(3).max(1000),
  conversationId: z.string().min(1).optional(),
  mode: askModeSchema.optional(),
});

/** True when `word` appears in `text` as a whole word, in any case. */
const has = (text: string, word: string) => new RegExp(`\\b${word}\\b`, 'i').test(text);

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function apiError(status: number, code: string, message: string): Response {
  return json(status, { error: { code, message } });
}

const notFound = () => apiError(404, 'NOT_FOUND', 'Route not found');
const rateLimited = () => apiError(429, 'RATE_LIMITED', 'Too many requests, try again later');

/** Waits, or rejects as fetch does when the signal aborts first. */
function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Cuts bytes into a few random pieces, so readers see events split at any byte. */
function* slices(bytes: Uint8Array): Generator<Uint8Array> {
  let start = 0;
  while (start < bytes.length) {
    const end = Math.min(bytes.length, start + 1 + Math.floor(Math.random() * (bytes.length / 2)));
    yield bytes.slice(start, end);
    start = end;
  }
}

function fileKind(file: File): 'pdf' | 'text' | null {
  const name = file.name.toLowerCase();
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (file.type === 'text/plain' || name.endsWith('.txt')) return 'text';
  return null;
}

function parseJson(body: RequestInit['body']): unknown {
  if (typeof body !== 'string') return undefined;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}

/** Picks the passages whose keywords the question mentions, best match first. */
function findPassages(text: string): Passage[] {
  const lower = text.toLowerCase();
  return PASSAGES.map((passage) => ({
    passage,
    hits: passage.keywords.filter((keyword) => lower.includes(keyword)).length,
  }))
    .filter(({ hits }) => hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 3)
    .map(({ passage }) => passage);
}

/**
 * What the agent does for a question: search first, read the best page, and calculate when
 * the question has a number in it. "toolfail" adds a request for a page that does not exist.
 * The magic words steer the mock, so they are left out of the search query shown to people.
 */
function planTools(question: string, searchText: string, passages: Passage[]): PlannedTool[] {
  const query =
    searchText
      .replace(/\b(?:slow|toolfail)\b[\s,;:]*/gi, '')
      .replace(/[\s?.!,;:]+$/, '')
      .trim() || searchText;
  const tools: PlannedTool[] = [{ name: 'search_document', input: { query }, ms: 420, ok: true }];
  if (has(question, 'toolfail')) {
    tools.push({ name: 'get_page', input: { page: 99 }, ms: 40, ok: false });
  }
  const [best] = passages;
  if (best) tools.push({ name: 'get_page', input: { page: best.page }, ms: 260, ok: true });
  if (/\d|calculat/i.test(question)) {
    const times = /\d+/.exec(question)?.[0] ?? '2';
    const amount = /\d[\d,]*/.exec(best?.snippet ?? '')?.[0]?.replace(/,/g, '') ?? '1';
    tools.push({
      name: 'calculate',
      input: { expression: `${amount} * ${times}` },
      ms: 90,
      ok: true,
    });
  }
  return tools;
}

function compose(passages: Passage[]): string {
  const [only] = passages;
  if (!only) return NOT_FOUND_ANSWER;
  if (passages.length === 1) return `${only.claim} [1].`;
  const lines = passages.map((passage, i) => `- ${passage.claim} [${i + 1}].`);
  return `Here is what the document says:\n\n${lines.join('\n')}`;
}

function loadState(storage: MockOptions['storage']): MockState {
  try {
    const saved = storage?.getItem(STATE_KEY);
    if (saved) {
      // Written by save() in this same format; anything unreadable lands in the catch.
      const { documents, conversations } = JSON.parse(saved) as {
        documents: [string, MockDocument][];
        conversations: [string, MockConversation][];
      };
      return { documents: new Map(documents), conversations: new Map(conversations) };
    }
  } catch {
    // Broken saved state: start empty.
  }
  return { documents: new Map(), conversations: new Map() };
}

export function createMockFetch(options: MockOptions) {
  const {
    maxUploadBytes,
    networkDelayMs = 250,
    processingMs = 3500,
    tokenDelayMs = 35,
    storage,
  } = options;
  const state = loadState(storage);

  function save(): void {
    try {
      storage?.setItem(
        STATE_KEY,
        JSON.stringify({
          documents: [...state.documents],
          conversations: [...state.conversations],
        }),
      );
    } catch {
      // Storage full or blocked: the mock keeps working from memory.
    }
  }

  function documentInfo(doc: MockDocument): DocumentInfo {
    const base = { id: doc.id, filename: doc.filename };
    if (Date.now() < doc.readyAt) {
      return { ...base, status: 'processing', page_count: null, error: null };
    }
    if (doc.fails) {
      return {
        ...base,
        status: 'failed',
        page_count: null,
        error: 'No readable text was found in this file',
      };
    }
    return { ...base, status: 'ready', page_count: doc.pages, error: null };
  }

  function upload(body: RequestInit['body']): Response {
    const file = body instanceof FormData ? body.get('file') : null;
    if (!(file instanceof File)) {
      return apiError(400, 'FILE_REQUIRED', 'Attach a file in the "file" field');
    }
    if (has(file.name, 'ratelimit')) return rateLimited();
    if (file.size > maxUploadBytes) {
      const mb = Math.round((maxUploadBytes / 1024 / 1024) * 10) / 10;
      return apiError(413, 'FILE_TOO_LARGE', `The file is larger than ${mb} MB`);
    }
    const kind = fileKind(file);
    if (!kind) {
      return apiError(415, 'UNSUPPORTED_FILE_TYPE', 'Only PDF and plain text files are supported');
    }
    if (file.size === 0) return apiError(400, 'EMPTY_FILE', 'The file is empty');

    const doc: MockDocument = {
      id: crypto.randomUUID(),
      filename: file.name,
      pages: kind === 'pdf' ? PDF_PAGES : 1,
      readyAt: Date.now() + processingMs,
      fails: has(file.name, 'fail'),
    };
    state.documents.set(doc.id, doc);
    save();
    return json(202, { id: doc.id, filename: doc.filename, status: 'processing' });
  }

  function getConversation(doc: MockDocument, conversationId: string): Response {
    const conversation = state.conversations.get(conversationId);
    if (!conversation || conversation.documentId !== doc.id) {
      return apiError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
    }
    return json(200, { conversationId, messages: conversation.messages });
  }

  function ask(doc: MockDocument, init: RequestInit): Response {
    const body = parseJson(init.body);
    if (body === undefined) return apiError(400, 'INVALID_BODY', 'Request body must be JSON');
    const parsed = askBodySchema.safeParse(body);
    if (!parsed.success) return apiError(400, 'INVALID_INPUT', z.prettifyError(parsed.error));
    const { question, mode = 'simple' } = parsed.data;

    const { status } = documentInfo(doc);
    if (status !== 'ready') {
      return apiError(409, 'DOCUMENT_NOT_READY', `Document is ${status}, not ready`);
    }
    if (has(question, 'ratelimit')) return rateLimited();
    if (has(question, 'unavailable')) {
      return apiError(502, 'PROVIDER_ERROR', 'The AI provider did not respond');
    }

    let conversationId = parsed.data.conversationId;
    let conversation = conversationId ? state.conversations.get(conversationId) : undefined;
    if (conversationId && conversation?.documentId !== doc.id) {
      return apiError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
    }
    if (!conversationId || !conversation) {
      conversationId = crypto.randomUUID();
      conversation = { documentId: doc.id, messages: [] };
      state.conversations.set(conversationId, conversation);
      save();
    }

    // A follow-up is rewritten into a question that stands on its own, using the last one.
    const previous = conversation.messages.findLast((m) => m.role === 'user')?.content;
    const rewrittenQuestion = previous ? `${question} (follow-up to: “${previous}”)` : null;

    const xss = has(question, 'xss');
    const passages = has(question, 'unknown')
      ? []
      : xss
        ? PASSAGES.slice(0, 1)
        : findPassages(rewrittenQuestion ?? question);
    const answer = xss ? XSS_ANSWER : compose(passages);
    const sources: Source[] = passages.map((passage, i) => ({
      chunkId: `${doc.id.slice(0, 8)}-p${passage.page}`,
      page: passage.page,
      snippet: passage.snippet,
      score: Math.round((0.82 - i * 0.07 - Math.random() * 0.03) * 1000) / 1000,
    }));
    const plannedTools =
      mode === 'agent' ? planTools(question, rewrittenQuestion ?? question, passages) : [];

    const tokens = answer.match(/\S+\s*/g) ?? [];
    const slow = has(question, 'slow');
    const interrupt = has(question, 'interrupt');
    const breakAt = interrupt || has(question, 'fail') ? Math.ceil(tokens.length / 2) : -1;
    const conversationRecord = conversation;
    const responseConversationId = conversationId;
    const started = Date.now();
    const encoder = new TextEncoder();
    // Aborting the request's signal fails the read, as with fetch; cancel() only stops.
    const stop = new AbortController();
    const signal = init.signal ? AbortSignal.any([init.signal, stop.signal]) : stop.signal;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (event: AskEvent) => {
          const text = `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;
          for (const piece of slices(encoder.encode(text))) controller.enqueue(piece);
        };

        const run = async () => {
          send({
            type: 'meta',
            data: { conversationId: responseConversationId, rewrittenQuestion },
          });
          await sleep(slow ? 1500 : networkDelayMs, signal);
          // Simple mode retrieves once, up front. The agent finds passages with its tools.
          if (mode === 'simple') send({ type: 'sources', data: sources });

          const toolCalls: ToolCall[] = [];
          for (const tool of plannedTools) {
            send({ type: 'tool', data: { name: tool.name, status: 'started', input: tool.input } });
            const ms = slow ? tool.ms * 5 : tool.ms;
            await sleep(ms, signal);
            send({ type: 'tool', data: { name: tool.name, status: 'finished', ms, ok: tool.ok } });
            toolCalls.push({ name: tool.name, ms });
            if (!tool.ok) continue;
            if (tool.name === 'search_document') send({ type: 'sources', data: sources });
            if (tool.name === 'get_page') {
              // A page read sends its passage as a source too; the client skips known ones.
              const read = sources.filter((source) => source.page === tool.input.page);
              send({ type: 'sources', data: read.map((source) => ({ ...source, score: 1 })) });
            }
          }

          for (const [i, text] of tokens.entries()) {
            if (i === breakAt) {
              if (interrupt) throw new TypeError('Network connection lost');
              send({
                type: 'error',
                data: { code: 'ANSWER_FAILED', message: 'The answer could not be completed' },
              });
              controller.close();
              return;
            }
            send({ type: 'token', data: { text } });
            await sleep(slow ? tokenDelayMs * 6 : tokenDelayMs, signal);
          }

          conversationRecord.messages.push(
            { role: 'user', content: question },
            { role: 'assistant', content: answer, sources },
          );
          save();
          const usage =
            passages.length === 0 && mode === 'simple'
              ? { inputTokens: 0, outputTokens: 0 }
              : {
                  inputTokens: 380 + sources.length * 150 + toolCalls.length * 220,
                  outputTokens: Math.ceil(answer.length / 4),
                };
          send({
            type: 'done',
            data: {
              answer,
              usage,
              latencyMs: Date.now() - started,
              toolCalls,
              steps: toolCalls.length + 1,
            },
          });
          controller.close();
        };

        run().catch((err: unknown) => {
          if (!stop.signal.aborted) controller.error(err);
        });
      },
      cancel() {
        stop.abort();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
    });
  }

  return async function mockFetch(path: string, init: RequestInit = {}): Promise<Response> {
    await sleep(networkDelayMs, init.signal);
    const method = (init.method ?? 'GET').toUpperCase();
    if (path === '/documents') return method === 'POST' ? upload(init.body) : notFound();

    const [, id = '', rest = ''] = /^\/documents\/([^/]+)(\/.+)?$/.exec(path) ?? [];
    if (!id) return notFound();
    const doc = state.documents.get(id);
    if (!doc) return apiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
    if (method === 'GET' && rest === '') return json(200, documentInfo(doc));
    if (method === 'POST' && rest === '/ask') return ask(doc, init);

    const [, conversationId = ''] = /^\/conversations\/([^/]+)$/.exec(rest) ?? [];
    if (method === 'GET' && conversationId) return getConversation(doc, conversationId);
    return notFound();
  };
}

export const mockFetch = createMockFetch({
  maxUploadBytes: env.maxUploadBytes,
  storage: typeof sessionStorage === 'undefined' ? undefined : sessionStorage,
});
