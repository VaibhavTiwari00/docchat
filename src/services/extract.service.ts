import { PDFParse } from 'pdf-parse';
import type { Page } from './chunk.service.js';

export type SupportedMimeType = 'application/pdf' | 'text/plain';

// Control characters (\p{Cc}) other than tab, newline and carriage return.
const CONTROL_CHARS = /[^\P{Cc}\t\n\r]/gu;

/**
 * Control characters are invisible bytes such as NUL or the escape character. Real text
 * never needs them, but broken or crafted files contain them: Postgres rejects NUL in
 * text columns, and escape sequences can garble logs and terminals. They are replaced
 * by a space, so words on both sides stay apart.
 */
export function cleanText(text: string): string {
  return text.replace(CONTROL_CHARS, ' ');
}

/**
 * Returns the text of each page. Page numbers start at 1 and are used for citations.
 * A text file has no pages, so it becomes page 1.
 */
export async function extractPages(file: Buffer, mimeType: SupportedMimeType): Promise<Page[]> {
  if (mimeType === 'text/plain') {
    return [{ page: 1, text: cleanText(file.toString('utf8')) }];
  }

  const parser = new PDFParse({ data: file });
  try {
    const result = await parser.getText();
    return result.pages.map(({ num, text }) => ({ page: num, text: cleanText(text) }));
  } finally {
    await parser.destroy();
  }
}
