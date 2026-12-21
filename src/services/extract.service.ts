import { PDFParse } from 'pdf-parse';
import type { Page } from './chunk.service.js';

export type SupportedMimeType = 'application/pdf' | 'text/plain';

/**
 * Returns the text of each page. Page numbers start at 1 and are used for citations.
 * A text file has no pages, so it becomes page 1.
 */
export async function extractPages(file: Buffer, mimeType: SupportedMimeType): Promise<Page[]> {
  if (mimeType === 'text/plain') {
    return [{ page: 1, text: file.toString('utf8') }];
  }

  const parser = new PDFParse({ data: file });
  try {
    const result = await parser.getText();
    return result.pages.map(({ num, text }) => ({ page: num, text }));
  } finally {
    await parser.destroy();
  }
}
