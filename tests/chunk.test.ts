import { describe, expect, it } from 'vitest';
import { chunkPages } from '../src/services/chunk.service.js';

const longText = Array.from({ length: 60 }, (_, i) => `This is sentence number ${i}.`).join(' ');

describe('chunkPages', () => {
  it('keeps every chunk within the size limit', () => {
    const chunks = chunkPages([{ page: 1, text: longText }], 200, 40);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.content.length).toBeLessThanOrEqual(200);
  });

  it('starts each chunk with the end of the previous one', () => {
    const [first, second] = chunkPages([{ page: 1, text: longText }], 200, 40);

    const start = second!.content.slice(0, 20);
    expect(first!.content.slice(-40)).toContain(start);
  });

  it('keeps page numbers and counts chunks across pages', () => {
    const chunks = chunkPages(
      [
        { page: 1, text: 'First page.' },
        { page: 2, text: 'Second   page.\n' },
      ],
      200,
      40,
    );

    expect(chunks).toEqual([
      { chunkIndex: 0, pageNumber: 1, content: 'First page.' },
      { chunkIndex: 1, pageNumber: 2, content: 'Second page.' },
    ]);
  });

  it('cuts a word that is longer than a chunk', () => {
    const chunks = chunkPages([{ page: 1, text: 'x'.repeat(500) }], 200, 0);

    expect(chunks.map((chunk) => chunk.content).join('')).toHaveLength(500);
  });

  it('returns nothing for empty pages', () => {
    expect(chunkPages([], 200, 40)).toEqual([]);
    expect(chunkPages([{ page: 1, text: ' \n\n ' }], 200, 40)).toEqual([]);
  });
});
