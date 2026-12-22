import { describe, expect, it } from 'vitest';
import { buildJudgePrompt, parseVerdict } from '../src/prompts/judge.js';

describe('judge', () => {
  it.each([
    ['{"verdict":"correct"}', 'correct'],
    ['```json\n{"verdict": "incorrect"}\n```', 'incorrect'],
    ['Sure! {"verdict":"correct"}', 'correct'],
    ['{"verdict":"maybe"}', null],
    ['correct', null],
    ['{not json}', null],
  ])('parses %j as %s', (reply, verdict) => {
    expect(parseVerdict(reply)).toBe(verdict);
  });

  it('puts the question, expected and candidate answers in the prompt', () => {
    const prompt = buildJudgePrompt('Leave?', '12 days', 'Twelve days [1].');

    expect(prompt.messages[0]!.content).toContain('Expected answer: 12 days');
    expect(prompt.messages[0]!.content).toContain('Candidate answer: Twelve days [1].');
  });
});
