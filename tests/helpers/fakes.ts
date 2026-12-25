import type { ContentBlock, LlmClient, LlmEvent, ToolPrompt, Usage } from '../../src/lib/llm.js';
import type { Prompt } from '../../src/prompts/answer.js';

/** The Docker database; CI sets TEST_DATABASE_URL to its own service. */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://docchat:docchat@localhost:5433/docchat';

/** A vector whose cosine similarity to the question vector (1, 0, 0, ...) is `similarity`. */
export const vectorWith = (similarity: number): number[] => {
  const vector = Array<number>(1024).fill(0);
  vector[0] = similarity;
  vector[1] = Math.sqrt(1 - similarity ** 2);
  return vector;
};

/** Splits a server-sent events body into { event, data } objects. */
export function parseSse(text: string) {
  return text
    .trim()
    .split('\n\n')
    .map((block) => {
      const [eventLine, dataLine] = block.split('\n');
      return { event: eventLine!.slice(7), data: JSON.parse(dataLine!.slice(6)) };
    });
}

/**
 * A fake model that streams its reply in two pieces and records every prompt it gets, so a
 * test can check what the real model would have been sent. No paid API is called.
 */
export function recordingLlm(
  reply: string | ((prompt: Prompt) => string),
  usage: Usage = { inputTokens: 50, outputTokens: 8 },
) {
  const prompts: Prompt[] = [];
  const llm: LlmClient = {
    async *stream(prompt) {
      prompts.push(prompt);
      const text = typeof reply === 'function' ? reply(prompt) : reply;
      const half = Math.ceil(text.length / 2);
      yield { type: 'text', text: text.slice(0, half) };
      yield { type: 'text', text: text.slice(half) };
      yield { type: 'usage', usage } satisfies LlmEvent;
    },
  };
  return { llm, prompts };
}

/** One scripted model turn: text to stream, tool calls to request, or both. */
export interface ScriptedTurn {
  text?: string;
  toolCalls?: { name: string; input: unknown }[];
  usage?: Usage;
}

/**
 * A fake model for agent mode. It plays the turns in order, one per call (or asks a function
 * for the next turn), and records each prompt, so a test can check what the model was sent:
 * tool results, error messages, the forced final call. No paid API is called.
 */
export function scriptedLlm(script: ScriptedTurn[] | ((prompt: ToolPrompt) => ScriptedTurn)) {
  const prompts: ToolPrompt[] = [];
  const llm: LlmClient = {
    // eslint-disable-next-line require-yield -- agent tests must never reach simple mode
    async *stream() {
      throw new Error('stream() is not scripted');
    },
    async *streamWithTools(prompt) {
      prompts.push(prompt);
      const turn = typeof script === 'function' ? script(prompt) : script[prompts.length - 1];
      if (!turn) throw new Error(`No scripted turn for call ${prompts.length}`);
      if (turn.text) {
        const half = Math.ceil(turn.text.length / 2);
        yield { type: 'text', text: turn.text.slice(0, half) };
        yield { type: 'text', text: turn.text.slice(half) };
      }
      const calls: ContentBlock[] = (turn.toolCalls ?? []).map(({ name, input }, i) => ({
        type: 'tool_call',
        id: `call_${prompts.length}_${i}`,
        name,
        input,
        signature: `sig_${prompts.length}`,
      }));
      const content: ContentBlock[] = [
        ...(turn.text ? [{ type: 'text' as const, text: turn.text }] : []),
        ...calls,
      ];
      yield {
        type: 'end',
        turn: {
          content,
          stopReason: calls.length > 0 ? 'tool_call' : 'answer',
          usage: turn.usage ?? { inputTokens: 100, outputTokens: 10 },
        },
      };
    },
  };
  return { llm, prompts };
}
