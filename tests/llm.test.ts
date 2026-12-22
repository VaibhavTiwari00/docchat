import { describe, expect, it, vi } from 'vitest';
import { createGeminiClient, LlmError, type LlmClient, type LlmEvent } from '../src/lib/llm.js';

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
