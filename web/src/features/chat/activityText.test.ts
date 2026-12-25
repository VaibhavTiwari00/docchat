// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  answerSteps,
  clip,
  formatCount,
  formatDuration,
  progressAnnouncement,
  searchedFor,
  toolLabel,
} from './activityText';
import { chatReducer, initialChatState, type Turn } from './chatReducer';

const streamingTurn = (changes: Partial<Turn>): Turn => {
  const [turn] = chatReducer(initialChatState, { type: 'ask', turnId: 't', question: 'Q?' }).turns;
  if (!turn) throw new Error('no turn');
  return { ...turn, ...changes };
};

describe('tool labels', () => {
  it('names each API tool with its input, while running and once finished', () => {
    const search = { name: 'search_document', input: { query: 'refund period' } };
    expect(toolLabel(search, false)).toBe('Searching for “refund period”…');
    expect(toolLabel(search, true)).toBe('Searched for “refund period”');
    const page = { name: 'get_page', input: { page: 7 } };
    expect(toolLabel(page, false)).toBe('Reading page 7…');
    expect(toolLabel(page, true)).toBe('Read page 7');
    const sum = { name: 'calculate', input: { expression: '1200 + 350' } };
    expect(toolLabel(sum, false)).toBe('Calculating…');
    expect(toolLabel(sum, true)).toBe('Calculated 1200 + 350');
  });

  it('falls back to plain words when the input is missing or unusable', () => {
    expect(toolLabel({ name: 'search_document' }, false)).toBe('Searching the document…');
    expect(toolLabel({ name: 'get_page', input: { page: 'seven' } }, false)).toBe(
      'Reading a page…',
    );
    expect(toolLabel({ name: 'get_page', input: { page: -2 } }, true)).toBe('Read a page');
    expect(toolLabel({ name: 'calculate', input: { expression: 42 } }, true)).toBe('Calculated');
  });

  it('gives a tool it does not know a plain line', () => {
    expect(toolLabel({ name: 'translate' }, false)).toBe('Using translate…');
    expect(toolLabel({ name: 'translate' }, true)).toBe('Used translate');
    expect(toolLabel({ name: '' }, false)).toBe('Using a tool…');
  });

  it('shortens long inputs to one line with an ellipsis', () => {
    const query = `refund ${'policy '.repeat(20)}`;
    const label = toolLabel({ name: 'search_document', input: { query } }, true);
    expect(label.length).toBeLessThanOrEqual('Searched for “”'.length + 60);
    expect(label).toMatch(/…”$/);
    expect(clip('a\n  b\tc')).toBe('a b c');
  });
});

describe('answer details', () => {
  it('formats durations and counts', () => {
    expect(formatDuration(88)).toBe('88 ms');
    expect(formatDuration(2412)).toBe('2.4 s');
    expect(formatCount(1234567)).toBe('1,234,567');
  });

  it('matches the server’s tool calls with the live ones, in order', () => {
    const steps = answerSteps(
      [
        { name: 'search_document', status: 'finished', input: { query: 'fees' }, ok: true },
        { name: 'get_page', status: 'finished', input: { page: 99 }, ok: false },
      ],
      {
        answer: 'x',
        usage: { inputTokens: 1, outputTokens: 1 },
        latencyMs: 1,
        toolCalls: [
          { name: 'search_document', ms: 412 },
          { name: 'get_page', ms: 30 },
          { name: 'calculate', ms: 3 },
        ],
      },
    );
    expect(steps).toEqual([
      { label: 'Searched for “fees”', ms: 412, ok: true },
      { label: 'Read page 99', ms: 30, ok: false },
      { label: 'Calculated', ms: 3, ok: undefined },
    ]);
  });

  it('shows a rewritten question only when it says something new', () => {
    expect(searchedFor({ question: 'And for sale items?', rewrittenQuestion: null })).toBeNull();
    expect(searchedFor({ question: 'Refunds?', rewrittenQuestion: ' refunds? ' })).toBeNull();
    expect(
      searchedFor({
        question: 'And for sale items?',
        rewrittenQuestion: 'What is the refund period for sale items?',
      }),
    ).toBe('What is the refund period for sale items?');
  });
});

describe('progress announcement', () => {
  it('says the running step, keeps it between steps and notes when writing starts', () => {
    expect(progressAnnouncement(streamingTurn({}))).toBe('Answering…');
    const reading = streamingTurn({
      tools: [
        { name: 'search_document', status: 'finished' },
        { name: 'get_page', status: 'running', input: { page: 7 } },
      ],
    });
    expect(progressAnnouncement(reading)).toBe('Reading page 7…');
    const between = streamingTurn({ tools: [{ name: 'get_page', status: 'finished' }] });
    expect(progressAnnouncement(between)).toBe('Reading a page…');
    expect(progressAnnouncement({ ...between, answer: 'The fee' })).toBe('Writing the answer…');
  });
});
