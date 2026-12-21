export interface Page {
  page: number;
  text: string;
}

export interface Chunk {
  chunkIndex: number;
  pageNumber: number;
  content: string;
}

// Tried in order: paragraph, then sentence, then word.
const SEPARATORS = [/\n\s*\n/, /(?<=[.!?])\s+/, /\s+/];

/** Splits text into pieces of at most maxLength, using the biggest natural break that works. */
function splitText(text: string, maxLength: number, separators = SEPARATORS): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean === '') return [];
  if (clean.length <= maxLength) return [clean];

  const [separator, ...rest] = separators;
  if (!separator) {
    // One very long word (a URL, for example): cut it by length.
    const head = clean.slice(0, maxLength);
    return [head, ...splitText(clean.slice(maxLength), maxLength, [])];
  }
  return text.split(separator).flatMap((part) => splitText(part, maxLength, rest));
}

/** Returns the last whole words of a chunk, to repeat at the start of the next one. */
function overlapTail(text: string, overlap: number): string {
  if (overlap === 0) return '';
  if (text.length <= overlap) return text;
  const tail = text.slice(-overlap);
  if (text.at(-overlap - 1) === ' ') return tail.trim();
  return tail.slice(tail.indexOf(' ') + 1);
}

/** Joins small pieces until the chunk is full, then starts the next one with the overlap. */
function mergePieces(pieces: string[], size: number, overlap: number): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces) {
    if (current && current.length + 1 + piece.length > size) {
      chunks.push(current);
      current = overlapTail(current, overlap);
    }
    current = current ? `${current} ${piece}` : piece;
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Chunking cuts a long text into small parts. Each part gets its own embedding,
 * so a search can find the exact paragraph instead of the whole document.
 * Chunks that are too big mix several topics, and chunks that are too small lose context.
 * The overlap repeats a little text, so an idea cut at a border is still complete in one chunk.
 * Pages are chunked separately, so every chunk has one page number to cite.
 */
export function chunkPages(pages: Page[], size: number, overlap: number): Chunk[] {
  // Leave room for the overlap and one space, so a full chunk never exceeds size.
  const pieceLength = Math.max(1, size - overlap - 1);
  return pages
    .flatMap(({ page, text }) =>
      mergePieces(splitText(text, pieceLength), size, overlap).map((content) => ({
        pageNumber: page,
        content,
      })),
    )
    .map((chunk, chunkIndex) => ({ chunkIndex, ...chunk }));
}
