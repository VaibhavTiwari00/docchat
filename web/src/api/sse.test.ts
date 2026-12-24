// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readSse, SseParser, type SseMessage } from './sse';

const encoder = new TextEncoder();

// Hindi and an emoji are several bytes each, so some split points fall inside a character.
const STREAM =
  'event: meta\ndata: {"conversationId":"c1"}\n\n' +
  ': keep-alive\n\n' +
  'event: token\ndata: {"text":"नमस्ते 👋 "}\n\n' +
  'data: line one\ndata: line two\n\n';

const EXPECTED: SseMessage[] = [
  { event: 'meta', data: '{"conversationId":"c1"}' },
  { event: 'token', data: '{"text":"नमस्ते 👋 "}' },
  { event: 'message', data: 'line one\nline two' },
];

function parse(chunks: Uint8Array[]): SseMessage[] {
  const parser = new SseParser();
  return [...chunks.flatMap((chunk) => parser.push(chunk)), ...parser.end()];
}

/** Every way of cutting the bytes into two chunks. */
function* splits(bytes: Uint8Array): Generator<Uint8Array[]> {
  for (let at = 1; at < bytes.length; at++) yield [bytes.slice(0, at), bytes.slice(at)];
}

describe('SseParser', () => {
  it('reads events, skips comments and joins multi-line data', () => {
    expect(parse([encoder.encode(STREAM)])).toEqual(EXPECTED);
  });

  it('gives the same events wherever the stream is split, even inside a character', () => {
    const bytes = encoder.encode(STREAM);
    for (const chunks of splits(bytes)) expect(parse(chunks)).toEqual(EXPECTED);
    expect(parse([...bytes].map((byte) => Uint8Array.of(byte)))).toEqual(EXPECTED);
  });

  it('accepts \\r\\n and \\r line ends, also when a chunk ends between \\r and \\n', () => {
    for (const lineEnd of ['\r\n', '\r']) {
      const bytes = encoder.encode(STREAM.replaceAll('\n', lineEnd));
      for (const chunks of splits(bytes)) expect(parse(chunks)).toEqual(EXPECTED);
    }
  });

  it('drops an event that the stream cut off before its blank line', () => {
    expect(parse([encoder.encode('event: token\ndata: {"text":"Hal')])).toEqual([]);
  });
});

describe('readSse', () => {
  it('reads the events of a response body', async () => {
    const bytes = encoder.encode(STREAM);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 7));
        controller.enqueue(bytes.slice(7));
        controller.close();
      },
    });
    const messages: SseMessage[] = [];
    for await (const message of readSse(body)) messages.push(message);
    expect(messages).toEqual(EXPECTED);
  });
});
