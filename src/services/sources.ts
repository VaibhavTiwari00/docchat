/** A passage the answer may cite, as the client receives it. */
export interface Source {
  chunkId: string;
  page: number;
  snippet: string;
  score: number;
}

export interface CitableChunk {
  id: string;
  page: number;
  content: string;
  score: number;
}

export const toSource = ({ id, page, content, score }: CitableChunk): Source => ({
  chunkId: id,
  page,
  snippet: content.slice(0, 200),
  score,
});

/**
 * Citation numbers: the client lists every source in the order it arrived and drops repeats,
 * and [n] in the answer means the n-th source in that list. In agent mode sources arrive in
 * several events, so this list gives each chunk its number the first time it appears and
 * keeps it. Tool results show the model the same numbers, so its citations match the client.
 */
export class SourceList {
  readonly #ids = new Map<string, number>();
  readonly items: Source[] = [];

  /** Returns the citation number of each chunk and the sources that are new. */
  add(chunks: CitableChunk[]): { ids: number[]; added: Source[] } {
    const added: Source[] = [];
    const ids = chunks.map((chunk) => {
      const known = this.#ids.get(chunk.id);
      if (known !== undefined) return known;
      const source = toSource(chunk);
      this.items.push(source);
      added.push(source);
      this.#ids.set(chunk.id, this.items.length);
      return this.items.length;
    });
    return { ids, added };
  }
}
