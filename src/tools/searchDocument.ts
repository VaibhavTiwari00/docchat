import { z } from 'zod';
import { retrieveChunks } from '../services/retrieve.service.js';
import { defineTool } from './types.js';

export const searchDocument = defineTool({
  name: 'search_document',
  description:
    'Searches the document for the passages closest in meaning to the query and returns them as numbered excerpts with their page. Use a short query about one topic, in words the document is likely to contain; to look up two topics, call it twice.',
  inputSchema: z.object({
    query: z
      .string()
      .trim()
      .min(2)
      .max(300)
      .describe('What to look for, as a short question or phrase.'),
    topK: z
      .number()
      .int()
      .min(1)
      .max(10)
      .optional()
      .describe('How many excerpts to return, 1 to 10.'),
  }),
  async handler({ query, topK }, ctx) {
    const retrieval = { ...ctx.retrieval, topK: topK ?? ctx.retrieval.topK };
    // The signal stops the embedding request when the tool runs out of time.
    const chunks = await retrieveChunks(retrieval, ctx.documentId, query, ctx.signal);
    if (chunks.length === 0) {
      return {
        text: 'No excerpts matched this query. Search for one topic at a time with a short query, or read a page with get_page.',
      };
    }
    return { chunks };
  },
});
