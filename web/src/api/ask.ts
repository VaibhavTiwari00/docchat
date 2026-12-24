import { readSse } from './sse';
import { askEventSchema, type AskEvent } from './types';

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Turns an answer stream into typed events (the AskEvent union). Each message is checked
 * against the API contract; one that does not match, such as an event type added by a
 * newer server, is skipped instead of breaking the whole answer.
 */
export async function* readAskEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AskEvent> {
  for await (const message of readSse(body)) {
    const parsed = askEventSchema.safeParse({ type: message.event, data: parseJson(message.data) });
    if (parsed.success) yield parsed.data;
  }
}
