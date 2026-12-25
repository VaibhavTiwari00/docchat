// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createApi } from './client';
import { ApiError, describeError } from './errors';
import { createMockFetch } from './mock/mockFetch';

const fast = { maxUploadBytes: 1024, networkDelayMs: 0, processingMs: 0, tokenDelayMs: 0 };

/** A client whose every request gets this one response. */
const answering = (body: string, status: number, type = 'application/json') =>
  createApi(async () => new Response(body, { status, headers: { 'Content-Type': type } }));

describe('API client', () => {
  it('uploads a file and reads its status', async () => {
    const api = createApi(createMockFetch(fast));
    const file = new File(['Hello'], 'notes.txt', { type: 'text/plain' });
    const uploaded = await api.uploadDocument(file);
    expect(uploaded).toMatchObject({ filename: 'notes.txt', status: 'processing' });
    expect(await api.getDocument(uploaded.id)).toMatchObject({ status: 'ready', page_count: 1 });
  });

  it('turns error responses into an ApiError with the code of the API', async () => {
    const api = createApi(createMockFetch(fast));
    await expect(api.uploadDocument(new File(['x'], 'slides.pptx'))).rejects.toMatchObject({
      status: 415,
      code: 'UNSUPPORTED_FILE_TYPE',
    });
    await expect(
      answering('<h1>Bad gateway</h1>', 502, 'text/html').getDocument('x'),
    ).rejects.toMatchObject({ status: 502, code: 'HTTP_ERROR' });
    await expect(answering('{"id":1}', 200).getDocument('x')).rejects.toMatchObject({
      code: 'BAD_RESPONSE',
    });
  });

  it('reports an unreachable server as status 0 and lets aborts through', async () => {
    const unreachable = createApi(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(unreachable.getDocument('x')).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
    const aborted = createApi(async () => {
      throw new DOMException('The operation was aborted.', 'AbortError');
    });
    await expect(aborted.getDocument('x')).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('reads a saved conversation, and reports one that is gone', async () => {
    const api = createApi(createMockFetch(fast));
    const doc = await api.uploadDocument(new File(['Hello'], 'notes.txt', { type: 'text/plain' }));
    let conversationId = '';
    for await (const event of api.ask(doc.id, { question: 'How much is a hotel night?' })) {
      if (event.type === 'meta') conversationId = event.data.conversationId;
    }
    const saved = await api.getConversation(doc.id, conversationId);
    expect(saved.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(saved.messages[1]?.sources).toEqual([expect.objectContaining({ page: 7 })]);
    await expect(api.getConversation(doc.id, 'nope')).rejects.toMatchObject({
      status: 404,
      code: 'CONVERSATION_NOT_FOUND',
    });
  });

  it('streams an answer as typed events, meta first and done last', async () => {
    const api = createApi(createMockFetch(fast));
    const doc = await api.uploadDocument(new File(['Hello'], 'notes.txt', { type: 'text/plain' }));
    const events = [];
    for await (const event of api.ask(doc.id, { question: 'How much is a hotel night?' })) {
      events.push(event);
    }
    expect(events[0]).toMatchObject({ type: 'meta', data: { rewrittenQuestion: null } });
    expect(events[1]).toMatchObject({ type: 'sources', data: [{ page: 7 }] });
    const text = events
      .filter((event) => event.type === 'token')
      .map((event) => event.data.text)
      .join('');
    expect(events.at(-1)).toMatchObject({ type: 'done', data: { answer: text } });
  });

  it('skips stream events it does not know or cannot read', async () => {
    const body =
      'event: party\ndata: {}\n\n' +
      'event: token\ndata: not json\n\n' +
      'event: token\ndata: {"text":"Hi"}\n\n';
    const events = [];
    for await (const event of answering(body, 200, 'text/event-stream').ask('doc', {
      question: 'Hello?',
    })) {
      events.push(event);
    }
    expect(events).toEqual([{ type: 'token', data: { text: 'Hi' } }]);
  });

  it('throws a refusal such as 409 before any event', async () => {
    const refusal = '{"error":{"code":"DOCUMENT_NOT_READY","message":"Document is processing"}}';
    const events = answering(refusal, 409).ask('doc', { question: 'Hello?' });
    await expect(events.next()).rejects.toMatchObject({ status: 409, code: 'DOCUMENT_NOT_READY' });
  });

  it('describes errors in plain words and says when a retry makes sense', () => {
    expect(describeError(new ApiError(429, 'RATE_LIMITED', 'Too many'))).toEqual({
      message: 'Too many requests. Try again in a moment.',
      canRetry: true,
    });
    expect(describeError(new ApiError(502, 'PROVIDER_ERROR', '')).canRetry).toBe(true);
    expect(describeError(new ApiError(415, 'UNSUPPORTED_FILE_TYPE', '')).canRetry).toBe(false);
    expect(
      describeError(new ApiError(413, 'FILE_TOO_LARGE', 'The file is larger than 5 MB')),
    ).toEqual({ message: 'The file is larger than 5 MB.', canRetry: false });
    expect(describeError(new ApiError(0, 'OFFLINE', '')).message).toMatch(/offline/);
  });
});
