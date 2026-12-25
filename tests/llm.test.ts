import { describe, expect, it, vi } from 'vitest';
import {
  createGeminiClient,
  LlmError,
  type LlmClient,
  type LlmEvent,
  type ToolLlmEvent,
  type ToolPrompt,
} from '../src/lib/llm.js';

const prompt = { system: 'Rules', messages: [{ role: 'user' as const, content: 'Hi' }] };

const textEvent = (text: string) =>
  `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\r\n\r\n`;
const usageEvent = `data: ${JSON.stringify({
  usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4, thoughtsTokenCount: 2 },
})}\r\n\r\n`;

/** Streams the text in small pieces of bytes, because a real network cuts it anywhere. */
function sseResponse(text: string): Response {
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
      controller.close();
    },
  });
  return new Response(body);
}

/** A fake fetch that gives these responses in order, so no real API is called. */
function clientWith(...responses: Response[]) {
  const fetchFn = vi.fn<typeof fetch>(async () => responses.shift()!);
  const client = createGeminiClient({ apiKey: 'test', model: 'test', baseDelayMs: 0, fetchFn });
  return { client, fetchFn };
}

async function collect(client: LlmClient): Promise<LlmEvent[]> {
  const events: LlmEvent[] = [];
  for await (const event of client.stream(prompt)) events.push(event);
  return events;
}

describe('createGeminiClient', () => {
  it('streams the text, then the usage', async () => {
    const { client } = clientWith(
      sseResponse(textEvent('नमस्ते ') + textEvent('there') + usageEvent),
    );

    expect(await collect(client)).toEqual([
      { type: 'text', text: 'नमस्ते ' },
      { type: 'text', text: 'there' },
      { type: 'usage', usage: { inputTokens: 10, outputTokens: 6 } },
    ]);
  });

  it('sends the rules and the message in separate fields', async () => {
    const { client, fetchFn } = clientWith(sseResponse(textEvent('ok')));

    await collect(client);

    expect(JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body))).toEqual({
      systemInstruction: { parts: [{ text: 'Rules' }] },
      contents: [{ role: 'user', parts: [{ text: 'Hi' }] }],
    });
  });

  it('retries on 429, then succeeds', async () => {
    const { client, fetchFn } = clientWith(
      new Response('', { status: 429 }),
      sseResponse(textEvent('ok')),
    );

    await expect(collect(client)).resolves.toHaveLength(2);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('throws LlmError after the last retry', async () => {
    const down = () => new Response('', { status: 503 });
    const { client, fetchFn } = clientWith(down(), down(), down());

    await expect(collect(client)).rejects.toThrow(
      new LlmError('LLM request failed with status 503'),
    );
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('throws when the answer has no text', async () => {
    const { client } = clientWith(sseResponse(usageEvent));

    await expect(collect(client)).rejects.toBeInstanceOf(LlmError);
  });
});

describe('createGeminiClient with tools', () => {
  const tools = [
    {
      name: 'calculate',
      description: 'Maths',
      parameters: { type: 'object', properties: { expression: { type: 'string' } } },
    },
  ];
  const partEvent = (part: object) =>
    `data: ${JSON.stringify({ candidates: [{ content: { parts: [part] } }] })}\r\n\r\n`;
  const toolPrompt = (overrides: Partial<ToolPrompt> = {}): ToolPrompt => ({
    system: 'Rules',
    messages: [{ role: 'user', content: 'Hi' }],
    tools,
    ...overrides,
  });

  async function collectTurn(client: LlmClient, prompt: ToolPrompt) {
    const events: ToolLlmEvent[] = [];
    for await (const event of client.streamWithTools!(prompt)) events.push(event);
    return events;
  }

  it('returns a tool call with its id and signature', async () => {
    const call = { id: 'call_1', name: 'calculate', args: { expression: '1 + 1' } };
    const { client } = clientWith(
      sseResponse(partEvent({ functionCall: call, thoughtSignature: 'SIG' }) + usageEvent),
    );

    expect(await collectTurn(client, toolPrompt())).toEqual([
      {
        type: 'end',
        turn: {
          content: [
            {
              type: 'tool_call',
              id: 'call_1',
              name: 'calculate',
              input: { expression: '1 + 1' },
              signature: 'SIG',
            },
          ],
          stopReason: 'tool_call',
          usage: { inputTokens: 10, outputTokens: 6 },
        },
      },
    ]);
  });

  it('streams the answer and keeps the signature sent in a last, empty part', async () => {
    const { client } = clientWith(
      sseResponse(
        partEvent({ text: 'Rs ' }) +
          partEvent({ text: '900' }) +
          partEvent({ text: '', thoughtSignature: 'SIG2' }),
      ),
    );

    expect(await collectTurn(client, toolPrompt())).toEqual([
      { type: 'text', text: 'Rs ' },
      { type: 'text', text: '900' },
      {
        type: 'end',
        turn: {
          content: [{ type: 'text', text: 'Rs 900', signature: 'SIG2' }],
          stopReason: 'answer',
          usage: { inputTokens: 0, outputTokens: 0 },
        },
      },
    ]);
  });

  it('sends the tools, earlier calls with their signatures, and the results', async () => {
    const { client, fetchFn } = clientWith(sseResponse(partEvent({ text: 'ok' })));

    await collectTurn(
      client,
      toolPrompt({
        toolChoice: 'none',
        messages: [
          { role: 'user', content: 'Hi' },
          {
            role: 'assistant',
            content: [
              {
                type: 'tool_call',
                id: 'call_1',
                name: 'calculate',
                input: { expression: '1 + 1' },
                signature: 'SIG',
              },
            ],
          },
          {
            role: 'tool',
            results: [
              { callId: 'call_1', name: 'calculate', content: '1 + 1 = 2', isError: false },
              { name: 'get_page', content: 'Page 99 does not exist.', isError: true },
            ],
          },
        ],
      }),
    );

    expect(JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body))).toEqual({
      systemInstruction: { parts: [{ text: 'Rules' }] },
      contents: [
        { role: 'user', parts: [{ text: 'Hi' }] },
        {
          role: 'model',
          parts: [
            {
              functionCall: { id: 'call_1', name: 'calculate', args: { expression: '1 + 1' } },
              thoughtSignature: 'SIG',
            },
          ],
        },
        {
          role: 'user',
          parts: [
            {
              functionResponse: {
                id: 'call_1',
                name: 'calculate',
                response: { output: '1 + 1 = 2' },
              },
            },
            {
              functionResponse: {
                name: 'get_page',
                response: { error: 'Page 99 does not exist.' },
              },
            },
          ],
        },
      ],
      tools: [{ functionDeclarations: tools }],
      toolConfig: { functionCallingConfig: { mode: 'NONE' } },
    });
  });

  it('throws when the turn has neither text nor a tool call', async () => {
    const { client } = clientWith(sseResponse(usageEvent));

    await expect(collectTurn(client, toolPrompt())).rejects.toBeInstanceOf(LlmError);
  });
});
