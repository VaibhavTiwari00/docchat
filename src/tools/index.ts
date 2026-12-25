import { z } from 'zod';
import type { JsonSchema, ToolDefinition } from '../lib/llm.js';
import { calculate } from './calculate.js';
import { getPage } from './getPage.js';
import { searchDocument } from './searchDocument.js';
import type { Tool } from './types.js';

export type { Tool, ToolContext, ToolOutput } from './types.js';
export { ToolError } from './types.js';

/** Every tool the agent may use. */
export const tools: readonly Tool[] = [searchDocument, getPage, calculate];

export type ParsedInput =
  { ok: true; input: Record<string, unknown> } | { ok: false; error: string };

/**
 * The model's input is untrusted JSON. It is checked against the tool's schema before the
 * handler runs; a mistake comes back as a readable message the model can act on.
 */
export function parseToolInput(tool: Tool, input: unknown): ParsedInput {
  const result = tool.inputSchema.safeParse(input);
  if (result.success) return { ok: true, input: result.data as Record<string, unknown> };
  return {
    ok: false,
    error: `The input for ${tool.name} is not valid:\n${z.prettifyError(result.error)}`,
  };
}

/**
 * The model API describes tool inputs with JSON Schema, while our code checks them with
 * Zod. Zod writes the JSON Schema from the same object, so the two cannot drift apart.
 * The OpenAPI 3.0 flavour is used because it is the subset Gemini's function
 * declarations accept: no "$schema" field and no keywords it does not know.
 */
export function toToolDefinitions(list: readonly Tool[] = tools): ToolDefinition[] {
  return list.map(({ name, description, inputSchema }) => ({
    name,
    description,
    parameters: z.toJSONSchema(inputSchema, { target: 'openapi-3.0', io: 'input' }) as JsonSchema,
  }));
}
