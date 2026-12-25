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

  it('keeps what each tool was given, how long it took and whether it worked', () => {
    const state = run([
      { type: 'ask', turnId: 't1', question: 'Fees on pages 3 and 9?', mode: 'agent' },
      event({ type: 'tool', data: { name: 'get_page', status: 'started', input: { page: 3 } } }),
      event({ type: 'tool', data: { name: 'get_page', status: 'started', input: { page: 9 } } }),
      // A finished event closes the oldest running call of that tool.
      event({ type: 'tool', data: { name: 'get_page', status: 'finished', ms: 80, ok: true } }),
      event({ type: 'tool', data: { name: 'get_page', status: 'finished', ms: 30, ok: false } }),
      event({ type: 'tool', data: { name: 'calculate', status: 'finished', ms: 5 } }),
    ]);
    expect(state.turns[0]?.mode).toBe('agent');
    expect(state.turns[0]?.tools).toEqual([
      { name: 'get_page', status: 'finished', input: { page: 3 }, ms: 80, ok: true },
      { name: 'get_page', status: 'finished', input: { page: 9 }, ms: 30, ok: false },
    ]);
  });

  it('keeps done.toolCalls and steps, and retry starts over in the mode it is given', () => {
    const toolCalls = [{ name: 'search_document', ms: 412 }];
    const done = run([ask, event({ type: 'done', data: { ...DONE, toolCalls, steps: 2 } })]);
    expect(done.turns[0]?.done).toMatchObject({ toolCalls, steps: 2 });
    expect(done.turns[0]?.mode).toBe('simple');
    const retried = chatReducer(done, { type: 'retry', turnId: 't1', mode: 'agent' });
    expect(retried.turns[0]).toMatchObject({ status: 'streaming', mode: 'agent', done: null });
  });

  it('rebuilds turns from saved messages, keeping each answer’s sources in order', () => {
    const state = chatReducer(initialChatState, {
      type: 'restored',
      conversationId: 'c-9',
      messages: [
        { role: 'assistant', content: 'An answer without its question is left out.' },
        { role: 'user', content: 'Hotel limit?' },
        { role: 'assistant', content: 'Rs 4,500 [1], or [2].', sources: [source(7), source(8)] },
        { role: 'user', content: 'And in Pune?' },
        { role: 'user', content: 'Leave days?' },
        { role: 'assistant', content: '21 a year [1].', sources: [source(8)] },
      ],
    });
    expect(state.conversationId).toBe('c-9');
    expect(state.turns.map((t) => [t.question, t.status, t.restored])).toEqual([
      ['Hotel limit?', 'done', true],
      ['And in Pune?', 'unanswered', true],
      ['Leave days?', 'done', true],
    ]);
    expect(state.turns[0]?.sources.map((s) => s.page)).toEqual([7, 8]);
    expect(state.turns[1]).toMatchObject({ answer: '', sources: [], done: null });
    expect(new Set(state.turns.map((t) => t.id)).size).toBe(3);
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
