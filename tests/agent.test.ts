import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createDb } from '../src/lib/db.js';
import type { LlmClient, ToolMessage } from '../src/lib/llm.js';
import { createLogger } from '../src/lib/logger.js';
import { AGENT_HISTORY_RULE, stepLimitNote } from '../src/prompts/agent.js';
import { HISTORY_RULE } from '../src/prompts/answer.js';
import { createApp } from '../src/server.js';
import { tools } from '../src/tools/index.js';
import { defineTool, type Tool } from '../src/tools/types.js';
import { parseSse, recordingLlm, scriptedLlm, TEST_DATABASE_URL } from './helpers/fakes.js';

// Uses the Docker database. The model and the embeddings are fakes: no paid API is called.
const db = createDb(TEST_DATABASE_URL, () => {});

const HOTEL = 'Hotel stays are capped at Rs 4,500 per night in metro cities.';
const MEALS = 'While travelling, you receive a daily meal allowance of Rs 900.';
const LAB_1 = 'A maximum of 2 people may work inside a test cell at the same time.';
const LAB_2 = 'The lab is open from 9:00 to 20:00.';

const axis = (i: number) => {
  const vector = Array<number>(1024).fill(0);
  vector[i] = 1;
  return vector;
};
// A query about hotels finds the hotel chunk, one about meals the meal chunk, others nothing.
const embed = vi.fn(async (texts: string[]) =>
  texts.map((text) => axis(/hotel/i.test(text) ? 0 : /meal/i.test(text) ? 1 : 9)),
);

let documentId = '';
beforeAll(async () => {
  const [doc] = await db.query<{ id: string }>(
    `INSERT INTO documents (filename, mime_type, status, page_count)
     VALUES ('handbook.pdf', 'application/pdf', 'ready', 8) RETURNING id`,
  );
  documentId = doc!.id;
  const chunks: [number, string, number][] = [
    [5, HOTEL, 0],
    [6, MEALS, 1],
    [8, LAB_1, 2],
    [8, LAB_2, 2],
  ];
  for (const [i, [page, content, axisIndex]] of chunks.entries()) {
    await db.query(
      `INSERT INTO chunks (document_id, chunk_index, page_number, content, embedding)
       VALUES ($1, $2, $3, $4, $5)`,
      [documentId, i, page, content, JSON.stringify(axis(axisIndex))],
    );
  }
});

afterAll(async () => {
  await db.query('DELETE FROM documents WHERE id = $1', [documentId]);
  await db.close();
});

interface AppOptions {
  llm: LlmClient;
  rewriteLlm?: LlmClient;
  agentMaxSteps?: number;
  toolTimeoutMs?: number;
  tools?: readonly Tool[];
  defaultMode?: 'simple' | 'agent';
}

const appWith = (options: AppOptions) =>
  createApp({
    db,
    logger: createLogger('silent'),
    embeddings: { embed },
    topK: 3,
    minSimilarity: 0.5,
    chunkSize: 800,
    chunkOverlap: 120,
    maxChunks: 2000,
    maxUploadMb: 1,
    rateLimitPerMin: 1000,
    corsOrigins: [],
    ...options,
  });

async function askAgent(app: ReturnType<typeof appWith>, body: object) {
  const res = await request(app)
    .post(`/documents/${documentId}/ask`)
    .send({ mode: 'agent', ...body });
  // An error before the stream starts is plain JSON, with no events to parse.
  return { res, events: res.type === 'text/event-stream' ? parseSse(res.text) : [] };
}

const ofType = (events: ReturnType<typeof parseSse>, type: string) =>
  events.filter((e) => e.event === type).map((e) => e.data);

const toolMessage = (messages: ToolMessage[]) =>
  messages.findLast((m): m is Extract<ToolMessage, { role: 'tool' }> => m.role === 'tool')!;

describe('agent mode', () => {
  it('calls a tool, sends the result back, then streams the answer', async () => {
    const { llm, prompts } = scriptedLlm([
      { toolCalls: [{ name: 'search_document', input: { query: 'meal allowance' } }] },
      { text: 'Hotels Rs 4,500 [1], meals Rs 900 [2].' },
    ]);
    const app = appWith({ llm });

    const { res, events } = await askAgent(app, { question: 'What is the hotel cap and more?' });

    expect(res.status).toBe(200);
    // The first search (by our code) and the model's search, each inside its tool events.
    expect(events.map((e) => e.event)).toEqual([
      'meta',
      'tool',
      'sources',
      'tool',
      'tool',
      'sources',
      'tool',
      'token',
      'token',
      'done',
    ]);
    expect(ofType(events, 'tool')).toEqual([
      {
        name: 'search_document',
        status: 'started',
        input: { query: 'What is the hotel cap and more?' },
      },
      { name: 'search_document', status: 'finished', ms: expect.any(Number), ok: true },
      { name: 'search_document', status: 'started', input: { query: 'meal allowance' } },
      { name: 'search_document', status: 'finished', ms: expect.any(Number), ok: true },
    ]);
    // The first search used the question; the model's search found the second source.
    expect(ofType(events, 'sources')).toEqual([
      [{ chunkId: expect.any(String), page: 5, snippet: HOTEL, score: expect.closeTo(1, 5) }],
      [{ chunkId: expect.any(String), page: 6, snippet: MEALS, score: expect.closeTo(1, 5) }],
    ]);
    expect(events.at(-1)!.data).toEqual({
      answer: 'Hotels Rs 4,500 [1], meals Rs 900 [2].',
      usage: { inputTokens: 200, outputTokens: 20 },
      latencyMs: expect.any(Number),
      toolCalls: [
        { name: 'search_document', ms: expect.any(Number) },
        { name: 'search_document', ms: expect.any(Number) },
      ],
      steps: 2,
    });

    // The model started with the first search, numbered from 1, and its tools.
    expect(prompts[0]!.tools.map((t) => t.name)).toEqual([
      'search_document',
      'get_page',
      'calculate',
    ]);
    const firstMessage = prompts[0]!.messages.at(-1)!;
    expect(firstMessage).toMatchObject({ role: 'user' });
    expect(String((firstMessage as { content: string }).content)).toMatch(
      /^First search for "What is the hotel cap and more\?":\n<excerpt id="1" page="5">/,
    );
    // The second call got the model's own turn back (with its signature) and the result.
    expect(prompts[1]!.messages.at(-2)).toEqual({
      role: 'assistant',
      content: [
        {
          type: 'tool_call',
          id: 'call_1_0',
          name: 'search_document',
          input: { query: 'meal allowance' },
          signature: 'sig_1',
        },
      ],
    });
    expect(toolMessage(prompts[1]!.messages).results).toEqual([
      {
        callId: 'call_1_0',
        name: 'search_document',
        isError: false,
        content: `<excerpt id="2" page="6">\n${MEALS}\n</excerpt>`,
      },
    ]);

    // Saved with every source in the order the client numbered them.
    const { conversationId } = events[0]!.data;
    const stored = await request(app).get(
      `/documents/${documentId}/conversations/${conversationId}`,
    );
    expect(stored.body.messages[1].sources).toEqual(ofType(events, 'sources').flat());
  });

  it('lets the model search again with other words when the first search finds nothing', async () => {
    const { llm, prompts } = scriptedLlm([
      { toolCalls: [{ name: 'search_document', input: { query: 'hotel cap per night' } }] },
      { text: 'Rs 4,500 per night [1].' },
    ]);

    const { events } = await askAgent(appWith({ llm }), { question: 'Where can I sleep?' });

    // Simple mode would answer "not found" here without asking the model.
    expect(ofType(events, 'sources').map((list) => list.length)).toEqual([0, 1]);
    expect(String((prompts[0]!.messages.at(-1) as { content: string }).content)).toContain(
      'No excerpts matched.',
    );
    expect(events.at(-1)!.data).toMatchObject({ answer: 'Rs 4,500 per night [1].', steps: 2 });
  });

  it('runs several tool calls in a row, in order, with a finished event for each start', async () => {
    const { llm, prompts } = scriptedLlm([
      { toolCalls: [{ name: 'search_document', input: { query: 'meal allowance' } }] },
      {
        toolCalls: [
          { name: 'get_page', input: { page: 8 } },
          { name: 'calculate', input: { expression: '4500 + 900' } },
        ],
      },
      { text: 'Rs 5,400 in total [1][2].' },
    ]);

    const { events } = await askAgent(appWith({ llm }), { question: 'Hotel cap plus meals?' });

    expect(ofType(events, 'tool')).toEqual([
      { name: 'search_document', status: 'started', input: { query: 'Hotel cap plus meals?' } },
      { name: 'search_document', status: 'finished', ms: expect.any(Number), ok: true },
      { name: 'search_document', status: 'started', input: { query: 'meal allowance' } },
      { name: 'search_document', status: 'finished', ms: expect.any(Number), ok: true },
      { name: 'get_page', status: 'started', input: { page: 8 } },
      { name: 'get_page', status: 'finished', ms: expect.any(Number), ok: true },
      { name: 'calculate', status: 'started', input: { expression: '4500 + 900' } },
      { name: 'calculate', status: 'finished', ms: expect.any(Number), ok: true },
    ]);
    // Page chunks are sources too, with score 1, numbered after the earlier ones.
    expect(
      ofType(events, 'sources').map((list) => list.map((s: { page: number }) => s.page)),
    ).toEqual([[5], [6], [8, 8]]);
    const done = events.at(-1)!.data;
    expect(done.toolCalls.map((c: { name: string }) => c.name)).toEqual([
      'search_document',
      'search_document',
      'get_page',
      'calculate',
    ]);
    expect(done.steps).toBe(3);

    const results = toolMessage(prompts[2]!.messages).results;
    expect(results.map((r) => r.name)).toEqual(['get_page', 'calculate']);
    expect(results[0]!.content).toBe(
      `<excerpt id="3" page="8">\n${LAB_1}\n</excerpt>\n<excerpt id="4" page="8">\n${LAB_2}\n</excerpt>`,
    );
    expect(results[1]!.content).toBe('4500 + 900 = 5400');
  });

  it('sends a tool error back to the model, which can then retry', async () => {
    const { llm, prompts } = scriptedLlm([
      { toolCalls: [{ name: 'get_page', input: { page: 99 } }] },
      { toolCalls: [{ name: 'get_page', input: { page: 8 } }] },
      { text: 'Two people [2].' },
    ]);

    const { events } = await askAgent(appWith({ llm }), { question: 'How many in a test cell?' });

    const finished = ofType(events, 'tool').filter((t) => t.status === 'finished');
    // The first search, the failed page, then the page that exists.
    expect(finished.map((t) => t.ok)).toEqual([true, false, true]);
    expect(toolMessage(prompts[1]!.messages).results).toEqual([
      {
        callId: 'call_1_0',
        name: 'get_page',
        isError: true,
        content: 'Page 99 does not exist: the document has 8 pages.',
      },
    ]);
    expect(events.at(-1)).toMatchObject({ event: 'done', data: { answer: 'Two people [2].' } });
  });

  it('rejects invalid input with a readable error and no input in the event', async () => {
    const { llm, prompts } = scriptedLlm([
      { toolCalls: [{ name: 'search_document', input: { query: 42 } }] },
      { text: 'Rs 4,500 [1].' },
    ]);

    const { events } = await askAgent(appWith({ llm }), { question: 'Hotel cap?' });

    expect(ofType(events, 'tool').slice(2)).toEqual([
      { name: 'search_document', status: 'started' },
      { name: 'search_document', status: 'finished', ms: expect.any(Number), ok: false },
    ]);
    const [result] = toolMessage(prompts[1]!.messages).results;
    expect(result).toMatchObject({ isError: true, name: 'search_document' });
    expect(result!.content).toContain('The input for search_document is not valid');
    expect(result!.content).toContain('query');
  });

  it('handles an unknown tool name without crashing', async () => {
    const { llm, prompts } = scriptedLlm([
      { toolCalls: [{ name: 'delete_document', input: { id: 'all' } }] },
      { text: 'I can only read the document.' },
    ]);

    const { res, events } = await askAgent(appWith({ llm }), { question: 'Delete it all?' });

    expect(res.status).toBe(200);
    expect(ofType(events, 'tool').slice(2)).toEqual([
      { name: 'delete_document', status: 'started' },
      { name: 'delete_document', status: 'finished', ms: expect.any(Number), ok: false },
    ]);
    expect(toolMessage(prompts[1]!.messages).results[0]).toMatchObject({
      isError: true,
      content: expect.stringContaining('There is no tool called "delete_document"'),
    });
    expect(events.at(-1)!.data.toolCalls).toEqual([
      { name: 'search_document', ms: expect.any(Number) },
      { name: 'delete_document', ms: expect.any(Number) },
    ]);
  });

  it('stops a runaway loop at the step limit with a best-effort answer that says so', async () => {
    const { llm, prompts } = scriptedLlm((prompt) =>
      prompt.toolChoice === 'none'
        ? { text: 'The hotel cap is Rs 4,500 [1].' }
        : { toolCalls: [{ name: 'calculate', input: { expression: '1 + 1' } }] },
    );

    const { events } = await askAgent(appWith({ llm, agentMaxSteps: 2 }), {
      question: 'Hotel cap?',
    });

    expect(prompts.map((p) => p.toolChoice)).toEqual(['auto', 'auto', 'none']);
    expect(prompts[2]!.system).toContain('You have used all your tool calls');
    const answer = `The hotel cap is Rs 4,500 [1].\n\n${stepLimitNote(2)}`;
    expect(
      ofType(events, 'token')
        .map((t) => t.text)
        .join(''),
    ).toBe(answer);
    expect(events.at(-1)!.data).toMatchObject({ answer, steps: 3 });
    // The first search and one calculation per step with tools.
    expect(events.at(-1)!.data.toolCalls).toHaveLength(3);
  });

  it('runs at most 5 tool calls of one turn and refuses the rest', async () => {
    const calc = { name: 'calculate', input: { expression: '1 + 1' } };
    const { llm, prompts } = scriptedLlm([
      { toolCalls: Array.from({ length: 7 }, () => calc) },
      { text: 'Two.' },
    ]);

    const { events } = await askAgent(appWith({ llm }), { question: 'Hotel cap?' });

    const tool = ofType(events, 'tool');
    // The first search, five calls that ran, then two refused ones without input.
    expect(tool.filter((t) => t.status === 'finished').map((t) => t.ok)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(tool.filter((t) => t.status === 'started').slice(-2)).toEqual([
      { name: 'calculate', status: 'started' },
      { name: 'calculate', status: 'started' },
    ]);
    const results = toolMessage(prompts[1]!.messages).results;
    expect(results.slice(0, 5).map((r) => r.content)).toEqual(Array(5).fill('1 + 1 = 2'));
    expect(results.slice(5)).toEqual([
      expect.objectContaining({
        isError: true,
        content: 'Too many tool calls at once; make fewer, more targeted calls.',
      }),
      expect.objectContaining({ isError: true }),
    ]);
    expect(events.at(-1)!.data).toMatchObject({ answer: 'Two.', steps: 2 });
    expect(events.at(-1)!.data.toolCalls).toHaveLength(8);
  });

  it('runs at most 10 tool calls in one answer, the first search included', async () => {
    const five = Array.from({ length: 5 }, () => ({
      name: 'calculate',
      input: { expression: '2 * 3' },
    }));
    const { llm, prompts } = scriptedLlm([
      { toolCalls: five },
      { toolCalls: five },
      { text: 'Six.' },
    ]);

    const { events } = await askAgent(appWith({ llm }), { question: 'Hotel cap?' });

    // 1 + 5 + 4 calls ran; the last call of the second turn was refused.
    const finished = ofType(events, 'tool').filter((t) => t.status === 'finished');
    expect(finished.map((t) => t.ok)).toEqual([...Array<boolean>(10).fill(true), false]);
    expect(toolMessage(prompts[2]!.messages).results.at(-1)).toMatchObject({
      isError: true,
      content: 'The tool call limit for this answer is reached; answer with the excerpts you have.',
    });
    expect(events.at(-1)!.data).toMatchObject({ answer: 'Six.', steps: 3 });
  });

  it('saves nothing when the client leaves in the middle of an answer', async () => {
    const app = appWith({ llm: scriptedLlm([{ text: 'Rs 4,500 per night [1].' }]).llm });
    const first = await askAgent(app, { question: 'What is the hotel cap?' });
    const conversationId = first.events[0]!.data.conversationId;

    // A model that writes a little, then waits until the request is aborted.
    let sawAbort!: () => void;
    const aborted = new Promise<void>((resolve) => (sawAbort = resolve));
    const hanging: LlmClient = {
      stream: () => {
        throw new Error('not used');
      },
      async *streamWithTools(_prompt, signal) {
        yield { type: 'text', text: 'Meals are ' };
        await new Promise<void>((resolve) => {
          signal?.addEventListener('abort', () => resolve(), { once: true });
        });
        sawAbort();
        signal?.throwIfAborted();
      },
    };
    const rewrite = recordingLlm('What is the daily meal allowance?');
    const server = appWith({ llm: hanging, rewriteLlm: rewrite.llm }).listen(0);
    const { port } = server.address() as { port: number };
    const client = new AbortController();

    try {
      const res = await fetch(`http://127.0.0.1:${port}/documents/${documentId}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'And meals?', conversationId, mode: 'agent' }),
        signal: client.signal,
      });
      // Read until the first piece of the answer arrives, then leave.
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let received = '';
      while (!received.includes('event: token')) {
        const { value, done } = await reader.read();
        if (done) throw new Error(`The stream ended before the answer: ${received}`);
        received += decoder.decode(value, { stream: true });
      }
      client.abort();
      await aborted;
      // Give a wrongly placed save (for example in a finally block) time to happen.
      await new Promise((resolve) => setTimeout(resolve, 100));
    } finally {
      server.close();
    }

    const stored = await request(app).get(
      `/documents/${documentId}/conversations/${conversationId}`,
    );
    expect(stored.body.messages.map((m: { content: string }) => m.content)).toEqual([
      'What is the hotel cap?',
      'Rs 4,500 per night [1].',
    ]);
  });

  it('stops a tool that takes too long and tells the model', async () => {
    const slow = defineTool({
      name: 'slow_tool',
      description: 'Never finishes in time.',
      inputSchema: z.object({}),
      handler: () => new Promise<never>(() => {}),
    });
    const { llm, prompts } = scriptedLlm([
      { toolCalls: [{ name: 'slow_tool', input: {} }] },
      { text: 'The tool was too slow.' },
    ]);

    const { events } = await askAgent(appWith({ llm, tools: [slow], toolTimeoutMs: 50 }), {
      question: 'Hotel cap?',
    });

    expect(ofType(events, 'tool').at(-1)).toMatchObject({ status: 'finished', ok: false });
    expect(toolMessage(prompts[1]!.messages).results[0]).toMatchObject({
      isError: true,
      content: 'The tool did not finish within 0.05 seconds.',
    });
    expect(events.at(-1)!.event).toBe('done');
  });

  it('refuses process.exit() in calculate, and the server keeps running', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit was called');
    });
    const { llm, prompts } = scriptedLlm([
      { toolCalls: [{ name: 'calculate', input: { expression: 'process.exit()' } }] },
      { text: 'I can only do arithmetic.' },
    ]);
    const app = appWith({ llm });

    const { events } = await askAgent(app, { question: 'Hotel cap?' });

    expect(exit).not.toHaveBeenCalled();
    exit.mockRestore();
    expect(ofType(events, 'tool').at(-1)).toMatchObject({ name: 'calculate', ok: false });
    expect(toolMessage(prompts[1]!.messages).results[0]!.content).toContain('Only numbers');
    expect((await request(app).get('/health')).status).toBe(200);
  });

  it('uses the history and the rewritten question for the first search', async () => {
    const { llm, prompts } = scriptedLlm([
      { text: 'Rs 4,500 per night [1].' },
      { text: 'Rs 900 a day [1].' },
    ]);
    const rewrite = recordingLlm('What is the daily meal allowance?');
    const app = appWith({ llm, rewriteLlm: rewrite.llm });

    const first = await askAgent(app, { question: 'What is the hotel cap?' });
    const conversationId = first.events[0]!.data.conversationId;
    const second = await askAgent(app, { question: 'And for food?', conversationId });

    expect(second.events[0]!.data).toEqual({
      conversationId,
      rewrittenQuestion: 'What is the daily meal allowance?',
    });
    expect(embed).toHaveBeenCalledWith(['What is the daily meal allowance?'], 'query');
    expect(ofType(second.events, 'tool')[0]).toEqual({
      name: 'search_document',
      status: 'started',
      input: { query: 'What is the daily meal allowance?' },
    });
    expect(ofType(second.events, 'sources')[0].map((s: { page: number }) => s.page)).toEqual([6]);
    const messages = prompts[1]!.messages;
    expect(messages.slice(0, 2)).toEqual([
      { role: 'user', content: 'What is the hotel cap?' },
      { role: 'assistant', content: 'Rs 4,500 per night.' },
    ]);
    const last = (messages[2] as { content: string }).content;
    expect(last.startsWith('First search for "What is the daily meal allowance?":')).toBe(true);
    expect(last.endsWith('Question: And for food?')).toBe(true);
    // Agent mode has its own history rule: simple mode's points at "the last message",
    // which in agent mode is often a tool result such as a calculation.
    expect(prompts[0]!.system).not.toContain(AGENT_HISTORY_RULE);
    expect(prompts[1]!.system).toContain(AGENT_HISTORY_RULE);
    expect(prompts[1]!.system).not.toContain(HISTORY_RULE);
  });

  it('follows DEFAULT_ASK_MODE when the request names no mode', async () => {
    const { llm, prompts } = scriptedLlm([{ text: 'Rs 4,500 [1].' }]);

    const res = await request(appWith({ llm, defaultMode: 'agent' }))
      .post(`/documents/${documentId}/ask`)
      .send({ question: 'Hotel cap?' });

    expect(res.status).toBe(200);
    expect(prompts).toHaveLength(1);
  });

  it('leaves simple mode exactly as it was: no tools, one step', async () => {
    const simple = recordingLlm('Rs 4,500 [1].');
    const streamWithTools = vi.fn();
    const app = appWith({ llm: { ...simple.llm, streamWithTools } });

    const res = await request(app)
      .post(`/documents/${documentId}/ask`)
      .send({ question: 'Hotel cap?', mode: 'simple' });

    const events = parseSse(res.text);
    expect(events.map((e) => e.event)).toEqual(['meta', 'sources', 'token', 'token', 'done']);
    expect(events.at(-1)!.data).toMatchObject({ toolCalls: [], steps: 1 });
    expect(streamWithTools).not.toHaveBeenCalled();
    expect(simple.prompts).toHaveLength(1);
  });

  it('answers 501 when the model client cannot call tools', async () => {
    const { llm } = recordingLlm('unused');

    const { res } = await askAgent(appWith({ llm }), { question: 'Hotel cap?' });

    expect(res.status).toBe(501);
    expect(res.body.error.code).toBe('AGENT_UNAVAILABLE');
  });

  it('rejects an unknown mode', async () => {
    const { llm } = scriptedLlm([]);

    const { res } = await askAgent(appWith({ llm }), { question: 'Hotel cap?', mode: 'turbo' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_INPUT');
  });

  it('keeps the real tools registered', () => {
    expect(tools.map((tool) => tool.name)).toEqual(['search_document', 'get_page', 'calculate']);
  });
});
