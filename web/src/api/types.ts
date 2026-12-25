import { z } from 'zod';

/**
 * The DocChat API contract, written once as Zod schemas. The TypeScript types come from the
 * schemas (z.infer), so they cannot drift apart, and the same schemas check what the server
 * sends at run time. A response that does not match is handled as an error instead of
 * breaking the page somewhere later. The real API and the mock both follow this file.
 */

export const documentStatusSchema = z.enum(['processing', 'ready', 'failed']);
export type DocumentStatus = z.infer<typeof documentStatusSchema>;

/** 202 response of POST /documents. */
export const uploadedDocumentSchema = z.object({
  id: z.string().min(1),
  filename: z.string(),
  status: documentStatusSchema,
});
export type UploadedDocument = z.infer<typeof uploadedDocumentSchema>;

/** Response of GET /documents/:id, polled while the document is processed. */
export const documentInfoSchema = uploadedDocumentSchema.extend({
  page_count: z.number().int().nullable(),
  error: z.string().nullish(),
});
export type DocumentInfo = z.infer<typeof documentInfoSchema>;

export const askModeSchema = z.enum(['simple', 'agent']);
export type AskMode = z.infer<typeof askModeSchema>;

/** JSON body of POST /documents/:id/ask. */
export interface AskRequest {
  question: string;
  conversationId?: string;
  mode?: AskMode;
}

export const sourceSchema = z.object({
  chunkId: z.string(),
  page: z.number().int(),
  snippet: z.string(),
  score: z.number(),
});
export type Source = z.infer<typeof sourceSchema>;

export const usageSchema = z.object({ inputTokens: z.number(), outputTokens: z.number() });
export type Usage = z.infer<typeof usageSchema>;

export const toolCallSchema = z.object({ name: z.string(), ms: z.number() });
export type ToolCall = z.infer<typeof toolCallSchema>;

export const doneSchema = z.object({
  answer: z.string(),
  usage: usageSchema,
  latencyMs: z.number(),
  // Part 6 adds these; a server without Part 6 leaves them out.
  toolCalls: z.array(toolCallSchema).optional(),
  steps: z.number().int().optional(),
});
export type DoneData = z.infer<typeof doneSchema>;

export const streamErrorSchema = z.object({ code: z.string(), message: z.string() });
export type StreamError = z.infer<typeof streamErrorSchema>;

/** What the agent gave a tool, e.g. { page: 7 } for get_page: written by the model. */
export const toolInputSchema = z.record(z.string(), z.unknown());
export type ToolInput = z.infer<typeof toolInputSchema>;

/**
 * Agent mode reports each tool call twice: "started" with the tool's checked input, then
 * "finished" with how long it took and whether it worked. The extra fields are optional,
 * so a server that sends only { name, status } still works.
 */
export const toolEventSchema = z.object({
  name: z.string(),
  status: z.enum(['started', 'finished']),
  input: toolInputSchema.optional(),
  ms: z.number().nonnegative().optional(),
  ok: z.boolean().optional(),
});
export type ToolEvent = z.infer<typeof toolEventSchema>;

/** One event of an answer stream: `type` is the SSE event name, `data` its JSON payload. */
export const askEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('meta'),
    data: z.object({ conversationId: z.string(), rewrittenQuestion: z.string().nullish() }),
  }),
  z.object({ type: z.literal('sources'), data: z.array(sourceSchema) }),
  z.object({ type: z.literal('tool'), data: toolEventSchema }),
  z.object({ type: z.literal('token'), data: z.object({ text: z.string() }) }),
  z.object({ type: z.literal('done'), data: doneSchema }),
  z.object({ type: z.literal('error'), data: streamErrorSchema }),
]);
export type AskEvent = z.infer<typeof askEventSchema>;

/** A saved message. Answers keep their sources in order, so restored citations still work. */
export const storedMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  sources: z.array(sourceSchema).nullish(),
});
export type StoredMessage = z.infer<typeof storedMessageSchema>;

/** Response of GET /documents/:id/conversations/:conversationId. */
export const conversationSchema = z.object({
  conversationId: z.string(),
  messages: z.array(storedMessageSchema),
});
export type Conversation = z.infer<typeof conversationSchema>;

/** Body of every error response: { error: { code, message } }. */
export const apiErrorBodySchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>;
