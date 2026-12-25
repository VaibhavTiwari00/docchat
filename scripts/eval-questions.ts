import { readFileSync } from 'node:fs';
import { z } from 'zod';

// A discriminated union: the "answerable" field decides which shape an item must have,
// so an answerable question without an expected page is rejected before any API call.
const questionSchema = z.discriminatedUnion('answerable', [
  z.object({
    id: z.string().min(1),
    question: z.string().min(3).max(1000),
    answerable: z.literal(true),
    expected: z.string().min(1),
    expectedPage: z.number().int().positive(),
  }),
  z.object({
    id: z.string().min(1),
    question: z.string().min(3).max(1000),
    answerable: z.literal(false),
    expected: z.null(),
    expectedPage: z.null(),
  }),
]);

export type EvalQuestion = z.infer<typeof questionSchema>;

/** A first question, then a follow-up that only makes sense after it. */
const followUpSchema = z.object({
  id: z.string().min(1),
  first: z.string().min(3).max(1000),
  followUp: z.string().min(3).max(1000),
  expectedPage: z.number().int().positive(),
});

export type EvalFollowUp = z.infer<typeof followUpSchema>;

/** A question that needs more than one search, a page lookup or a calculation. */
const agentQuestionSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['calculation', 'multi-search', 'page-lookup']),
  question: z.string().min(3).max(1000),
  /** The judge compares the answer with this. */
  expected: z.string().min(1),
  /** Each must appear in the answer; commas inside numbers are ignored. */
  keywords: z.array(z.string().min(1)).min(1),
  /** Every page the answer needs: a hit means the sources include all of them. */
  expectedPages: z.array(z.number().int().positive()).min(1),
});

export type EvalAgentQuestion = z.infer<typeof agentQuestionSchema>;

/** Reads and validates a JSON list; exits with a readable message when it is invalid. */
function loadList<T>(path: string, schema: z.ZodType<T>): T[] {
  const result = z
    .array(schema)
    .min(1)
    .safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!result.success) {
    console.error(`Invalid ${path}:\n${z.prettifyError(result.error)}`);
    process.exit(1);
  }
  return result.data;
}

export const loadQuestions = (path = 'eval/questions.json'): EvalQuestion[] =>
  loadList(path, questionSchema);

export const loadFollowUps = (path = 'eval/followups.json'): EvalFollowUp[] =>
  loadList(path, followUpSchema);

export const loadAgentQuestions = (path = 'eval/agent-questions.json'): EvalAgentQuestion[] =>
  loadList(path, agentQuestionSchema);
