import type { Db } from '../lib/db.js';
import type { EmbeddingsClient } from '../lib/embeddings.js';

export interface RetrievedChunk {
  id: string;
  page: number;
  content: string;
  score: number;
}

export interface RetrieveDeps {
  db: Db;
  embeddings: EmbeddingsClient;
  topK: number;
  minSimilarity: number;
}

/**
 * Cosine similarity compares the direction of two vectors: 1 means the same meaning,
 * and a value near 0 means unrelated. pgvector's <=> operator returns the cosine
 * distance, which is 1 - similarity, so the smallest distance is the best match.
 *
 * MATERIALIZED makes Postgres pick this document's chunks first and compare them all.
 * The vector index searches every document at once, so it could fill its short list
 * with chunks of other documents and miss ours.
 */
async function findNearestChunks(db: Db, documentId: string, vector: number[], limit: number) {
  return db.query<RetrievedChunk>(
    `WITH document_chunks AS MATERIALIZED (
       SELECT id, page_number, content, embedding FROM chunks WHERE document_id = $2
     )
     SELECT id, page_number AS page, content, 1 - (embedding <=> $1) AS score
     FROM document_chunks
     ORDER BY embedding <=> $1
     LIMIT $3`,
    [JSON.stringify(vector), documentId, limit],
  );
}

/**
 * Finds the chunks closest in meaning to the question. Returns [] when nothing is close
 * enough. The signal stops the embedding request; the database query is too short to need it.
 */
export async function retrieveChunks(
  deps: RetrieveDeps,
  documentId: string,
  question: string,
  signal?: AbortSignal,
): Promise<RetrievedChunk[]> {
  const [vector] = signal
    ? await deps.embeddings.embed([question], 'query', signal)
    : await deps.embeddings.embed([question], 'query');
  const chunks = await findNearestChunks(deps.db, documentId, vector!, deps.topK);
  return chunks.filter((chunk) => chunk.score >= deps.minSimilarity);
}
