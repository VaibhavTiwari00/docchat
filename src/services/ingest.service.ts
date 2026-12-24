import type { Db, Queryable } from '../lib/db.js';
import { EmbeddingsError, type EmbeddingsClient } from '../lib/embeddings.js';
import { AppError } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';
import { chunkPages, type Chunk } from './chunk.service.js';
import { extractPages, type SupportedMimeType } from './extract.service.js';

export interface IngestDeps {
  db: Db;
  embeddings: EmbeddingsClient;
  logger: Logger;
  chunkSize: number;
  chunkOverlap: number;
  maxChunks: number;
}

async function insertChunk(tx: Queryable, documentId: string, chunk: Chunk, vector: number[]) {
  // pgvector reads a vector written as text: '[0.1,0.2,...]'.
  await tx.query(
    `INSERT INTO chunks (document_id, chunk_index, page_number, content, embedding)
     VALUES ($1, $2, $3, $4, $5)`,
    [documentId, chunk.chunkIndex, chunk.pageNumber, chunk.content, JSON.stringify(vector)],
  );
}

async function markReady(tx: Queryable, documentId: string, pageCount: number) {
  await tx.query(`UPDATE documents SET status = 'ready', page_count = $2 WHERE id = $1`, [
    documentId,
    pageCount,
  ]);
}

async function markFailed(db: Queryable, documentId: string, error: string) {
  await db.query(`UPDATE documents SET status = 'failed', error = $2 WHERE id = $1`, [
    documentId,
    error,
  ]);
}

/** Only our own errors have a message that is safe and useful to store. */
function shortError(err: unknown): string {
  if (err instanceof AppError || err instanceof EmbeddingsError) return err.message;
  return 'Could not process the file';
}

/**
 * Ingestion runs once per file: extract the text, chunk it, embed the chunks, store them.
 * All chunks are saved in one transaction, so a failure never leaves half a document.
 * It never throws: the result is the document's status, which the client polls.
 */
export async function ingestDocument(
  deps: IngestDeps,
  documentId: string,
  file: Buffer,
  mimeType: SupportedMimeType,
): Promise<void> {
  const { db, embeddings, logger } = deps;
  try {
    const pages = await extractPages(file, mimeType);
    const chunks = chunkPages(pages, deps.chunkSize, deps.chunkOverlap);
    if (chunks.length === 0) {
      throw new AppError(422, 'NO_TEXT', 'The file has no readable text');
    }
    // Checked before embedding: every chunk costs an embedding call and a database row.
    if (chunks.length > deps.maxChunks) {
      throw new AppError(
        422,
        'TOO_MANY_CHUNKS',
        `The document is too long: more than ${deps.maxChunks} chunks`,
      );
    }

    const vectors = await embeddings.embed(chunks.map((chunk) => chunk.content));

    await db.transaction(async (tx) => {
      for (const [i, chunk] of chunks.entries()) {
        await insertChunk(tx, documentId, chunk, vectors[i]!);
      }
      await markReady(tx, documentId, pages.length);
    });
    logger.info({ documentId, pages: pages.length, chunks: chunks.length }, 'document ready');
  } catch (err) {
    logger.error({ err, documentId }, 'ingestion failed');
    await markFailed(db, documentId, shortError(err)).catch((markErr: unknown) =>
      logger.error({ err: markErr, documentId }, 'could not mark document as failed'),
    );
  }
}
