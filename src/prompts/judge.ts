import { z } from 'zod';
import type { Prompt } from './answer.js';

/**
 * LLM-as-judge: a second model call grades an answer against the expected one. A keyword
 * check fails when the answer says the same thing in other words ("twelve" for "12");
 * a judge understands meaning. Judges can be wrong too, so the eval reports a keyword
 * match next to it, and the verdict must be strict JSON that Zod validates.
 */
export const judgeSchema = z.object({ verdict: z.enum(['correct', 'incorrect']) });

export type JudgeVerdict = z.infer<typeof judgeSchema>['verdict'];

const JUDGE_SYSTEM = `You grade answers produced by a document question-answering system.

Rules:
- Compare the candidate answer with the expected answer for the given question.
- The verdict is "correct" when the candidate states the expected fact, in any wording or language. Extra correct detail and citations like [1] are fine.
- The verdict is "incorrect" when the fact is missing, different, or the candidate says it could not find the answer.
- Reply with JSON only, exactly in this form: {"verdict":"correct"} or {"verdict":"incorrect"}`;

export function buildJudgePrompt(question: string, expected: string, answer: string): Prompt {
  return {
    system: JUDGE_SYSTEM,
    messages: [
      {
        role: 'user',
        content: `Question: ${question}\nExpected answer: ${expected}\nCandidate answer: ${answer}`,
      },
    ],
  };
}

/** Reads the verdict from the model's reply; returns null when the reply is not valid. */
export function parseVerdict(reply: string): JudgeVerdict | null {
  // Models sometimes wrap JSON in a code fence, so take the first {...} in the reply.
  const json = /\{[^{}]*\}/.exec(reply)?.[0];
  if (!json) return null;
  try {
    const result = judgeSchema.safeParse(JSON.parse(json));
    return result.success ? result.data.verdict : null;
  } catch {
    return null;
  }
}
