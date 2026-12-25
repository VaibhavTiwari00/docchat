import type { z } from 'zod';
import type { Db } from '../lib/db.js';
import type { Logger } from '../lib/logger.js';
import type { RetrieveDeps } from '../services/retrieve.service.js';
import type { CitableChunk } from '../services/sources.js';

/**
 * What a tool gets from the server. The document id comes from the URL, never from the
 * model's input: no input schema has a document field, so a tool cannot be talked into
 * reading another document.
 */
export interface ToolContext {
  documentId: string;
  db: Db;
  logger: Logger;
  /** Embeddings and limits for searching. */
  retrieval: RetrieveDeps;
  /** Aborted when the tool runs out of time or the client goes away. */
  signal: AbortSignal;
}

export interface ToolOutput {
  /** Passages of the document; the agent numbers them so the answer can cite them. */
  chunks?: CitableChunk[];
  /** A short result or note for the model, such as the value of a calculation. */
  text?: string;
}

/**
 * A tool is a plain function with a name, a description for the model and a Zod schema
 * for its input. The model only ever sends JSON; the agent checks it against the schema
 * before the handler runs, so the handler gets typed, valid input. Plain functions like
 * these could later be offered through an MCP server without rewriting them.
 */
export interface Tool<Schema extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  inputSchema: Schema;
  handler(input: z.output<Schema>, ctx: ToolContext): Promise<ToolOutput>;
}

/** Keeps the input type of each tool while the registry holds them in one list. */
export const defineTool = <Schema extends z.ZodType>(tool: Tool<Schema>): Tool<Schema> => tool;

/** An expected failure whose message helps the model, e.g. "page 40 does not exist". */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}
