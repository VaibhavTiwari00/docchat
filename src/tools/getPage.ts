import { z } from 'zod';
import type { CitableChunk } from '../services/sources.js';
import { defineTool, ToolError } from './types.js';

/** A page can be long; more text than this would crowd out everything else in the prompt. */
export const PAGE_TEXT_LIMIT = 6000;

export const getPage = defineTool({
  name: 'get_page',
  description:
    'Returns the text of one page of the document in reading order, as numbered excerpts. Use it when the question names a page, or to read the rest of a page that a search found.',
  inputSchema: z.object({
    page: z.number().int().min(1).max(100_000).describe('The page number; the first page is 1.'),
  }),
  async handler({ page }, ctx) {
    const [document] = await ctx.db.query<{ page_count: number | null }>(
      'SELECT page_count FROM documents WHERE id = $1',
      [ctx.documentId],
    );
    const pageCount = document?.page_count ?? 0;
    if (page > pageCount) {
      throw new ToolError(`Page ${page} does not exist: the document has ${pageCount} pages.`);
    }

    const rows = await ctx.db.query<{ id: string; content: string }>(
      `SELECT id, content FROM chunks WHERE document_id = $1 AND page_number = $2
       ORDER BY chunk_index`,
      [ctx.documentId, page],
    );
    if (rows.length === 0) return { text: `Page ${page} has no text.` };

    // Joins the page's chunks in order until the limit; a chunk that does not fit is cut.
    const chunks: CitableChunk[] = [];
    let used = 0;
    for (const row of rows) {
      const room = PAGE_TEXT_LIMIT - used;
      if (room <= 0) break;
      const content = row.content.slice(0, room);
      chunks.push({ id: row.id, page, content, score: 1 });
      used += content.length;
    }
    const shown = chunks.reduce((sum, chunk) => sum + chunk.content.length, 0);
    const total = rows.reduce((sum, row) => sum + row.content.length, 0);
    if (shown < total) {
      return {
        chunks,
        text: `Page ${page} was cut after ${PAGE_TEXT_LIMIT} characters. Use search_document to find text further down the page.`,
      };
    }
    return { chunks };
  },
});
