import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { extractPages } from '../src/services/extract.service.js';

describe('extractPages', () => {
  it('returns the text of each PDF page with its page number', async () => {
    const pdf = await readFile(new URL('./fixtures/sample.pdf', import.meta.url));

    const pages = await extractPages(pdf, 'application/pdf');

    expect(pages.map((p) => p.page)).toEqual([1, 2]);
    expect(pages[0]?.text).toContain('refund policy');
    expect(pages[1]?.text).toContain('shipping');
  });

  it('treats a text file as one page', async () => {
    const pages = await extractPages(Buffer.from('Hello\nworld'), 'text/plain');

    expect(pages).toEqual([{ page: 1, text: 'Hello\nworld' }]);
  });
});
