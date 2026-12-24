import { describe, expect, it } from 'vitest';
import type { AskEvent, Source } from '../../api/types';
import { chatReducer, initialChatState, type ChatAction, type ChatState } from './chatReducer';

const source = (page: number): Source => ({
  chunkId: `chunk-${page}`,
  page,
  snippet: `Text of page ${page}`,
  score: 0.8,
});
const DONE = {
  answer: 'Final answer [1].',
  usage: { inputTokens: 10, outputTokens: 5 },
  latencyMs: 900,
};

const ask: ChatAction = { type: 'ask', turnId: 't1', question: 'What is it?' };
const tokens = (text: string): ChatAction => ({ type: 'tokens', turnId: 't1', text });
const event = (data: Exclude<AskEvent, { type: 'token' }>): ChatAction => ({
  type: 'event',
  turnId: 't1',
  event: data,
});
const run = (actions: ChatAction[], state: ChatState = initialChatState) =>
  actions.reduce(chatReducer, state);

describe('chatReducer', () => {
  it('builds an answer from meta, sources, tokens and done', () => {
    const state = run([
      ask,
      event({ type: 'meta', data: { conversationId: 'c-1', rewrittenQuestion: null } }),
      event({ type: 'sources', data: [source(3)] }),
      tokens('Final '),
      tokens('answer'),
      event({ type: 'done', data: DONE }),
    ]);
    expect(state.conversationId).toBe('c-1');
    expect(state.turns).toEqual([
      expect.objectContaining({
        status: 'done',
        answer: 'Final answer [1].',
        sources: [source(3)],
        done: DONE,
      }),
    ]);
  });

  it('merges repeated sources and follows each tool from start to finish', () => {
    const state = run([
      ask,
      event({ type: 'sources', data: [source(3)] }),
      event({ type: 'tool', data: { name: 'search', status: 'started' } }),
      event({ type: 'sources', data: [source(3), source(5)] }),
      event({ type: 'tool', data: { name: 'search', status: 'finished' } }),
      event({ type: 'tool', data: { name: 'read_page', status: 'started' } }),
    ]);
    expect(state.turns[0]?.sources.map((s) => s.page)).toEqual([3, 5]);
    expect(state.turns[0]?.tools).toEqual([
      { name: 'search', status: 'finished' },
      { name: 'read_page', status: 'running' },
    ]);
  });

  it('keeps the partial text when the stream breaks, and retry starts the turn over', () => {
    const broken = run([ask, tokens('Half an'), { type: 'interrupted', turnId: 't1' }]);
    expect(broken.turns[0]).toMatchObject({
      status: 'interrupted',
      answer: 'Half an',
      error: { canRetry: true },
    });
    expect(chatReducer(broken, { type: 'retry', turnId: 't1' }).turns[0]).toMatchObject({
      status: 'streaming',
      answer: '',
      error: null,
    });
  });

  it('turns an error event into a failed turn that keeps its text', () => {
    const state = run([
      ask,
      tokens('Partial'),
      event({ type: 'error', data: { code: 'ANSWER_FAILED', message: 'Stream failed' } }),
    ]);
    expect(state.turns[0]).toMatchObject({
      status: 'failed',
      answer: 'Partial',
      error: { message: 'The answer couldn’t be completed.', canRetry: true },
    });
  });

  it('ignores anything that arrives after a turn has ended', () => {
    const stopped = run([ask, tokens('Partial'), { type: 'stopped', turnId: 't1' }]);
    expect(run([tokens(' more'), event({ type: 'done', data: DONE })], stopped)).toBe(stopped);
  });

  it('keeps finished turns as the same objects while the next answer streams', () => {
    const before = run([
      ask,
      event({ type: 'done', data: DONE }),
      { type: 'ask', turnId: 't2', question: 'And then?' },
    ]);
    const after = chatReducer(before, { type: 'tokens', turnId: 't2', text: 'Next' });
    expect(after.turns[0]).toBe(before.turns[0]);
    expect(after.turns[1]?.answer).toBe('Next');
  });

  it('forgets the turns and the conversation on reset (New chat)', () => {
    const state = run([
      ask,
      event({ type: 'meta', data: { conversationId: 'c-1' } }),
      { type: 'reset' },
    ]);
    expect(state).toEqual(initialChatState);
  });
});
