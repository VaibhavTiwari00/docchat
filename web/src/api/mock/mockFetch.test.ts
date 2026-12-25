// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { askEventSchema, type AskEvent } from '../types';
import { createMockFetch } from './mockFetch';

type MockFetch = ReturnType<typeof createMockFetch>;

const fast = { maxUploadBytes: 1024, networkDelayMs: 0, processingMs: 20, tokenDelayMs: 0 };
// Tests that must see "processing" get a window a busy machine cannot miss.
const PROCESSING_MS = 400;
const withProcessing = { ...fast, processingMs: PROCESSING_MS };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function upload(fetch: MockFetch, name: string, content = 'Some text', type = 'text/plain') {
  const form = new FormData();
  form.append('file', new File([content], name, { type }));
  return fetch('/documents', { method: 'POST', body: form });
}

async function readyDocument(fetch: MockFetch): Promise<string> {
  const { id } = (await (await upload(fetch, 'handbook.pdf', '%PDF-1.7')).json()) as { id: string };
  await wait(30);
  return id;
}

function ask(fetch: MockFetch, id: string, body: object, signal?: AbortSignal) {
  return fetch(`/documents/${id}/ask`, { method: 'POST', body: JSON.stringify(body), signal });
}

/** Reads a whole answer stream and checks every event against the API contract. */
async function readEvents(res: Response): Promise<AskEvent[]> {
  const blocks = (await res.text()).split('\n\n').filter(Boolean);
  return blocks.map((block) => {
    const [eventLine = '', dataLine = ''] = block.split('\n');
    return askEventSchema.parse({
      type: eventLine.replace('event: ', ''),
      data: JSON.parse(dataLine.replace('data: ', '')),
    });
  });
}

async function errorCode(res: Response) {
  return [res.status, ((await res.json()) as { error: { code: string } }).error.code];
}

describe('mock API', () => {
  it('moves an upload from processing to ready', async () => {
    const fetch = createMockFetch(withProcessing);
    const res = await upload(fetch, 'handbook.pdf', '%PDF-1.7');
    expect(res.status).toBe(202);
    const { id, status } = (await res.json()) as { id: string; status: string };
    expect(status).toBe('processing');
    expect(await (await fetch(`/documents/${id}`)).json()).toMatchObject({ status: 'processing' });
    await wait(PROCESSING_MS + 50);
    expect(await (await fetch(`/documents/${id}`)).json()).toMatchObject({
      status: 'ready',
      page_count: 12,
    });
  });

  it('rejects bad uploads with the status codes of the API', async () => {
    const fetch = createMockFetch(fast);
    expect(await errorCode(await fetch('/documents', { method: 'POST' }))).toEqual([
      400,
      'FILE_REQUIRED',
    ]);
    expect(await errorCode(await upload(fetch, 'notes.docx', 'x', ''))).toEqual([
      415,
      'UNSUPPORTED_FILE_TYPE',
    ]);
    expect(await errorCode(await upload(fetch, 'big.txt', 'x'.repeat(2048)))).toEqual([
      413,
      'FILE_TOO_LARGE',
    ]);
    expect(await errorCode(await upload(fetch, 'empty.txt', ''))).toEqual([400, 'EMPTY_FILE']);
    expect(await errorCode(await upload(fetch, 'ratelimit.txt'))).toEqual([429, 'RATE_LIMITED']);
  });

  it('fails processing for a file named "fail" and refuses questions before ready', async () => {
    const fetch = createMockFetch(withProcessing);
    const { id } = (await (await upload(fetch, 'will-fail.pdf')).json()) as { id: string };
    expect(await errorCode(await ask(fetch, id, { question: 'What is this?' }))).toEqual([
      409,
      'DOCUMENT_NOT_READY',
    ]);
    await wait(PROCESSING_MS + 50);
    expect(await (await fetch(`/documents/${id}`)).json()).toMatchObject({
      status: 'failed',
      error: expect.any(String),
    });
  });

  it('validates questions like the API', async () => {
    const fetch = createMockFetch(fast);
    const id = await readyDocument(fetch);
    expect(await errorCode(await ask(fetch, id, { question: 'hi' }))).toEqual([
      400,
      'INVALID_INPUT',
    ]);
    const notJson = await fetch(`/documents/${id}/ask`, { method: 'POST', body: '{' });
    expect(await errorCode(notJson)).toEqual([400, 'INVALID_BODY']);
    const stranger = await ask(fetch, id, { question: 'Leave days?', conversationId: 'nope' });
    expect(await errorCode(stranger)).toEqual([404, 'CONVERSATION_NOT_FOUND']);
    expect(await errorCode(await fetch('/documents/nope'))).toEqual([404, 'DOCUMENT_NOT_FOUND']);
  });

  it('streams meta, sources, tokens and done in simple mode', async () => {
    const fetch = createMockFetch(fast);
    const id = await readyDocument(fetch);
    const events = await readEvents(await ask(fetch, id, { question: 'How many leave days?' }));
    expect(events.map((e) => e.type).filter((t, i, all) => all[i - 1] !== t)).toEqual([
      'meta',
      'sources',
      'token',
      'done',
    ]);
    const done = events.at(-1);
    if (done?.type !== 'done') throw new Error('no done event');
    const tokens = events.flatMap((e) => (e.type === 'token' ? [e.data.text] : []));
    expect(tokens.join('')).toBe(done.data.answer);
    expect(done.data.answer).toContain('[1]');
    expect(done.data.steps).toBe(1);
  });

  it('runs tools in agent mode and rewrites follow-up questions', async () => {
    const fetch = createMockFetch(fast);
    const id = await readyDocument(fetch);
    const first = await readEvents(
      await ask(fetch, id, { question: 'Hotel limit for 3 nights?', mode: 'agent' }),
    );
    const meta = first[0];
    if (meta?.type !== 'meta') throw new Error('no meta event');
    expect(meta.data.rewrittenQuestion).toBeNull();
    expect(first.filter((e) => e.type === 'tool').map((e) => e.data)).toEqual([
      { name: 'search_document', status: 'started', input: { query: 'Hotel limit for 3 nights' } },
      { name: 'search_document', status: 'finished', ms: 420, ok: true },
      { name: 'get_page', status: 'started', input: { page: 7 } },
      { name: 'get_page', status: 'finished', ms: 260, ok: true },
      { name: 'calculate', status: 'started', input: { expression: '4500 * 3' } },
      { name: 'calculate', status: 'finished', ms: 90, ok: true },
    ]);
    // The agent finds its passages with the search tool, so they come after it starts.
    const types = first.map((e) => e.type);
    expect(types.indexOf('sources')).toBeGreaterThan(types.indexOf('tool'));
    const done = first.at(-1);
    expect(done?.type === 'done' && done.data.toolCalls).toEqual([
      { name: 'search_document', ms: 420 },
      { name: 'get_page', ms: 260 },
      { name: 'calculate', ms: 90 },
    ]);

    const { conversationId } = meta.data;
    const followUp = await readEvents(
      await ask(fetch, id, { question: 'And elsewhere?', conversationId }),
    );
    expect(followUp[0]).toMatchObject({
      type: 'meta',
      data: { conversationId, rewrittenQuestion: expect.stringContaining('Hotel limit') },
    });
    const stored = await fetch(`/documents/${id}/conversations/${conversationId}`);
    expect(((await stored.json()) as { messages: unknown[] }).messages).toHaveLength(4);
  });

  it('reports a failed tool call for "toolfail", and the agent still answers', async () => {
    const fetch = createMockFetch(fast);
    const id = await readyDocument(fetch);
    const events = await readEvents(
      await ask(fetch, id, { question: 'Hotel stays, toolfail', mode: 'agent' }),
    );
    const tools = events.flatMap((e) => (e.type === 'tool' ? [e.data] : []));
    // The magic word steers the mock; it is not part of what the agent searches for.
    expect(tools[0]).toEqual({
      name: 'search_document',
      status: 'started',
      input: { query: 'Hotel stays' },
    });
    expect(tools).toContainEqual({ name: 'get_page', status: 'started', input: { page: 99 } });
    expect(tools).toContainEqual({ name: 'get_page', status: 'finished', ms: 40, ok: false });
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      data: { answer: expect.stringContaining('[1]') },
    });
  });

  it('ends with an error event for "fail" and breaks the stream for "interrupt"', async () => {
    const fetch = createMockFetch(fast);
    const id = await readyDocument(fetch);
    const failed = await readEvents(await ask(fetch, id, { question: 'Leave days, fail' }));
    expect(failed.at(-1)).toMatchObject({ type: 'error', data: { code: 'ANSWER_FAILED' } });
    expect(failed.some((e) => e.type === 'done')).toBe(false);

    const broken = await ask(fetch, id, { question: 'Leave days, interrupt' });
    await expect(broken.text()).rejects.toThrow('Network connection lost');
  });

  it('fails the read with an AbortError when the request is aborted', async () => {
    const fetch = createMockFetch({ ...fast, tokenDelayMs: 20 });
    const id = await readyDocument(fetch);
    const controller = new AbortController();
    const res = await ask(fetch, id, { question: 'How many leave days?' }, controller.signal);
    const reader = res.body?.getReader();
    if (!reader) throw new Error('no body');
    await reader.read();
    controller.abort();
    // Pieces queued before the abort may still arrive; the read after them must fail.
    const readToEnd = async () => {
      while (!(await reader.read()).done);
    };
    await expect(readToEnd()).rejects.toMatchObject({ name: 'AbortError' });
  });
});
