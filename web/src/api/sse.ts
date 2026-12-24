/** One server-sent event: its name and its data. */
export interface SseMessage {
  event: string;
  data: string;
}

/**
 * Server-sent events (SSE) are plain text: "field: value" lines, with a blank line after
 * each event. The network hands that text over in chunks of any size, so one event can
 * arrive in pieces, one chunk can hold several events, and a chunk can even end inside a
 * multi-byte character. The parser keeps the unfinished rest until the next chunk, and its
 * TextDecoder in streaming mode does the same for unfinished characters.
 */
export class SseParser {
  #decoder = new TextDecoder();
  #buffer = '';
  #event = '';
  #data: string[] = [];

  /** Feeds a chunk of bytes; returns the events it completes. */
  push(chunk: Uint8Array): SseMessage[] {
    this.#buffer += this.#decoder.decode(chunk, { stream: true });
    return this.#drain(false);
  }

  /** The stream has ended. An event cut off before its blank line is dropped, as in the standard. */
  end(): SseMessage[] {
    this.#buffer += this.#decoder.decode();
    const messages = this.#drain(true);
    this.#buffer = '';
    this.#event = '';
    this.#data = [];
    return messages;
  }

  #drain(final: boolean): SseMessage[] {
    const messages: SseMessage[] = [];
    const lineEnd = /\r\n|\r|\n/g;
    let start = 0;
    for (let match = lineEnd.exec(this.#buffer); match; match = lineEnd.exec(this.#buffer)) {
      // A \r at the very end may be the first half of \r\n: wait for the next chunk.
      if (!final && match[0] === '\r' && match.index === this.#buffer.length - 1) break;
      this.#line(this.#buffer.slice(start, match.index), messages);
      start = match.index + match[0].length;
    }
    this.#buffer = this.#buffer.slice(start);
    return messages;
  }

  #line(line: string, messages: SseMessage[]): void {
    if (line === '') {
      if (this.#data.length > 0) {
        messages.push({ event: this.#event || 'message', data: this.#data.join('\n') });
      }
      this.#event = '';
      this.#data = [];
      return;
    }
    if (line.startsWith(':')) return; // A comment, such as a keep-alive.
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') this.#event = value;
    else if (field === 'data') this.#data.push(value);
    // "id" and "retry" only matter for EventSource reconnects, which DocChat does not use.
  }
}

/** Reads a response body as a sequence of server-sent events. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseMessage> {
  const parser = new SseParser();
  const reader = body.getReader();
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      yield* parser.push(value);
    }
    finished = true;
    yield* parser.end();
  } finally {
    // Leaving early (Stop, or an error in the caller) also cancels the download.
    if (!finished) await reader.cancel().catch(() => undefined);
  }
}
