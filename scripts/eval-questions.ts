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

/** Reads and validates the question set; exits with a readable message when it is invalid. */
export function loadQuestions(path = 'eval/questions.json'): EvalQuestion[] {
  const result = z
    .array(questionSchema)
    .min(1)
    .safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!result.success) {
    console.error(`Invalid ${path}:\n${z.prettifyError(result.error)}`);
    process.exit(1);
  }
  return result.data;
}
