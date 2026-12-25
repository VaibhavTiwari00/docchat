import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDb } from '../src/lib/db.js';
import { createLogger } from '../src/lib/logger.js';
import { calculate, evaluateExpression } from '../src/tools/calculate.js';
import { getPage, PAGE_TEXT_LIMIT } from '../src/tools/getPage.js';
import {
  parseToolInput,
  ToolError,
  tools,
  toToolDefinitions,
  type ToolContext,
} from '../src/tools/index.js';
import { searchDocument } from '../src/tools/searchDocument.js';
import { TEST_DATABASE_URL } from './helpers/fakes.js';

// Uses the Docker database. The embeddings are fake, so no paid API is called.
const db = createDb(TEST_DATABASE_URL, () => {});

/** A unit vector along one axis: chunks on different axes have similarity 0. */
const axis = (i: number) => {
  const vector = Array<number>(1024).fill(0);
  vector[i] = 1;
  return vector;
};
// Each query is embedded on the axis of its topic, so a search finds exactly that chunk.
const embeddings = {
  embed: async (texts: string[]) =>
    texts.map((text) => axis(/hotel/i.test(text) ? 0 : /meal/i.test(text) ? 1 : 9)),
};

async function newDocument(pageCount: number, chunks: [number, string, number][]) {
  const [doc] = await db.query<{ id: string }>(
    `INSERT INTO documents (filename, mime_type, status, page_count)
     VALUES ('t.pdf', 'application/pdf', 'ready', $1) RETURNING id`,
    [pageCount],
  );
  for (const [i, [page, content, axisIndex]] of chunks.entries()) {
    await db.query(
      `INSERT INTO chunks (document_id, chunk_index, page_number, content, embedding)
       VALUES ($1, $2, $3, $4, $5)`,
      [doc!.id, i, page, content, JSON.stringify(axis(axisIndex))],
    );
  }
  return doc!.id;
}

const ids: Record<string, string> = {};
const context = (documentId: string): ToolContext => ({
  documentId,
  db,
  logger: createLogger('silent'),
  retrieval: { db, embeddings, topK: 3, minSimilarity: 0.5 },
  signal: new AbortController().signal,
});

beforeAll(async () => {
  ids.handbook = await newDocument(8, [
    [5, 'Hotel stays are capped at Rs 4,500 per night in metro cities.', 0],
    [6, 'The daily meal allowance is Rs 900.', 1],
    [8, 'Lab rule one.', 2],
    [8, 'Lab rule two.', 2],
    [3, 'a'.repeat(2500), 3],
    [3, 'b'.repeat(2500), 3],
    [3, 'c'.repeat(2500), 3],
  ]);
  ids.other = await newDocument(5, [[5, 'SECRET hotel text of another document.', 0]]);
});

afterAll(async () => {
  await db.query('DELETE FROM documents WHERE id = ANY($1)', [Object.values(ids)]);
  await db.close();
});

describe('tool registry', () => {
  it('offers exactly the three tools, each with a JSON schema for the model', () => {
    const definitions = toToolDefinitions(tools);

    expect(definitions.map((d) => d.name)).toEqual(['search_document', 'get_page', 'calculate']);
    expect(definitions[1]).toEqual({
      name: 'get_page',
      description: expect.any(String),
      parameters: {
        type: 'object',
        properties: {
          page: {
            type: 'integer',
            minimum: 1,
            maximum: 100_000,
            description: expect.any(String),
          },
        },
        required: ['page'],
      },
    });
    // The model can never choose a document: no tool takes a document id.
    for (const { parameters } of definitions) {
      expect(JSON.stringify(parameters)).not.toMatch(/document/i);
      expect(parameters).not.toHaveProperty('$schema');
    }
  });

  it.each([
    ['search_document', searchDocument, { query: 42 }, 'query'],
    ['get_page', getPage, { page: 'three' }, 'page'],
    ['get_page', getPage, { page: 0 }, 'page'],
    ['calculate', calculate, {}, 'expression'],
    ['calculate', calculate, { expression: '1+'.repeat(150) }, 'expression'],
  ])('rejects bad input for %s with a readable error', (name, tool, input, field) => {
    const parsed = parseToolInput(tool, input);

    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.error).toContain(`The input for ${name} is not valid`);
      expect(parsed.error).toContain(field);
    }
  });

  it('drops a document id that the model adds to its input', () => {
    const parsed = parseToolInput(searchDocument, { query: 'hotel cap', documentId: ids.other });

    expect(parsed).toEqual({ ok: true, input: { query: 'hotel cap' } });
  });
});

describe('calculate', () => {
  it.each([
    ['50000 + 15000', '65000'],
    ['4500 * 4 + 900 * 4', '21600'],
    ['0.1 + 0.2', '0.3'],
    ['20% * 60000', '12000'],
    ['26 * 7 - 90', '92'],
    ['round(10 / 3, 2)', '3.33'],
    ['max(3, 7) - min(2, 9)', '5'],
    ['(4500 + 3000) / 2', '3750'],
    ['12345 * 6789 + 4500 * 4', '83828205'],
    ['2 ^ 10', '1024'],
    ['-5 + 3', '-2'],
    ['123456789 * 1000', '123456789000'],
  ])('computes %s exactly as %s', (expression, result) => {
    expect(evaluateExpression(expression)).toBe(result);
  });

  it.each([
    'process.exit()',
    'process.exit(1)',
    'import({}, {})',
    'evaluate("1 + 1")',
    'a = 5',
    'f(x) = x',
    '[1, 2, 3]',
    '1:1000000000',
    'cos(1)',
    '10!',
    '5 km',
    'x + 1',
    '"text"',
    '3 > 2',
    'true',
    '2 == 2 ? 1 : 0',
    'constructor',
  ])('refuses %s without running it', (expression) => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit was called');
    });

    expect(() => evaluateExpression(expression)).toThrow(ToolError);
    expect(exit).not.toHaveBeenCalled();
    exit.mockRestore();
  });

  it('explains thousands separators and refuses a division by zero', () => {
    expect(() => evaluateExpression('4,500 + 3,000')).toThrow(/Remove thousands separators/);
    expect(() => evaluateExpression('1 / 0')).toThrow(/not a finite number/);
  });

  it('refuses separators inside functions instead of reading them as arguments', () => {
    // Without the check, mathjs would read this as max(4, 500, 3, 0) and answer 500.
    expect(() => evaluateExpression('max(4,500, 3,000)')).toThrow(/Remove thousands separators/);
    expect(() => evaluateExpression('1,234,567 * 2')).toThrow(/Remove thousands separators/);
    // Real argument lists still work: a space after the comma, or not three digits.
    expect(evaluateExpression('max(4500, 3000)')).toBe('4500');
    expect(evaluateExpression('max(1, 200)')).toBe('200');
    expect(evaluateExpression('round(3.14159,2)')).toBe('3.14');
  });

  it('returns the expression with its result', async () => {
    const output = await calculate.handler({ expression: '4500 * 3' }, context(ids.handbook!));

    expect(output).toEqual({ text: '4500 * 3 = 13500' });
  });
});

describe('get_page', () => {
  it("returns the page's chunks in reading order, as citable excerpts", async () => {
    const output = await getPage.handler({ page: 8 }, context(ids.handbook!));

    expect(output.text).toBeUndefined();
    expect(output.chunks).toEqual([
      { id: expect.any(String), page: 8, content: 'Lab rule one.', score: 1 },
      { id: expect.any(String), page: 8, content: 'Lab rule two.', score: 1 },
    ]);
  });

  it(`cuts a long page at ${PAGE_TEXT_LIMIT} characters and says so`, async () => {
    const output = await getPage.handler({ page: 3 }, context(ids.handbook!));

    const length = output.chunks!.reduce((sum, chunk) => sum + chunk.content.length, 0);
    expect(length).toBe(PAGE_TEXT_LIMIT);
    expect(output.chunks!.map((c) => c.content[0])).toEqual(['a', 'b', 'c']);
    expect(output.text).toContain('was cut');
  });

  it('says when a page does not exist or has no text', async () => {
    await expect(getPage.handler({ page: 99 }, context(ids.handbook!))).rejects.toThrow(
      new ToolError('Page 99 does not exist: the document has 8 pages.'),
    );
    expect(await getPage.handler({ page: 2 }, context(ids.handbook!))).toEqual({
      text: 'Page 2 has no text.',
    });
  });
});

describe('document scoping', () => {
  it('search_document reads only the document from the URL', async () => {
    const parsed = parseToolInput(searchDocument, { query: 'hotel cap', documentId: ids.other });
    if (!parsed.ok) throw new Error(parsed.error);

    const output = await searchDocument.handler(
      parsed.input as { query: string },
      context(ids.handbook!),
    );

    expect(output.chunks!.map((c) => c.content)).toEqual([
      'Hotel stays are capped at Rs 4,500 per night in metro cities.',
    ]);
  });

  it('get_page reads only the document from the URL', async () => {
    const output = await getPage.handler({ page: 5 }, context(ids.handbook!));

    expect(output.chunks!.map((c) => c.content)).toEqual([
      'Hotel stays are capped at Rs 4,500 per night in metro cities.',
    ]);
  });

  it('search_document says when nothing matched', async () => {
    const output = await searchDocument.handler({ query: 'parking rules' }, context(ids.handbook!));

    expect(output).toEqual({ text: expect.stringContaining('No excerpts matched') });
  });

  it('search_document hands its signal to the embedding call, so a timeout stops it', async () => {
    const embed = vi.fn(embeddings.embed);
    const ctx = context(ids.handbook!);
    ctx.retrieval = { ...ctx.retrieval, embeddings: { embed } };

    await searchDocument.handler({ query: 'hotel cap' }, ctx);

    expect(embed).toHaveBeenCalledWith(['hotel cap'], 'query', ctx.signal);
  });
});
