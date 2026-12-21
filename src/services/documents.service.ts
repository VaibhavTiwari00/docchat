import type { Db } from '../lib/db.js';
import { AppError } from '../lib/errors.js';
import type { SupportedMimeType } from './extract.service.js';
import { ingestDocument, type IngestDeps } from './ingest.service.js';

export interface DocumentRow {
  id: string;
  filename: string;
  status: 'processing' | 'ready' | 'failed';
  page_count: number | null;
  error: string | null;
}

/** Looks at the real bytes: a file name or Content-Type header is easy to fake. */
function detectMimeType(file: Buffer): SupportedMimeType {
  if (file.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(file);
    if (!text.includes('\0')) return 'text/plain';
  } catch {
    // Not valid UTF-8, so it is not a text file either.
  }
  throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'Only PDF and plain text files are allowed');
}

async function insertDocument(db: Db, filename: string, mimeType: string): Promise<DocumentRow> {
  const [row] = await db.query<DocumentRow>(
    `INSERT INTO documents (filename, mime_type) VALUES ($1, $2)
     RETURNING id, filename, status, page_count, error`,
    [filename, mimeType],
  );
  return row!;
}

export async function getDocument(db: Db, id: string): Promise<DocumentRow> {
  const [row] = await db.query<DocumentRow>(
    'SELECT id, filename, status, page_count, error FROM documents WHERE id = $1',
    [id],
  );
  if (!row) throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
  return row;
}

/** Saves the document, then starts ingestion without waiting for it to finish. */
export async function uploadDocument(
  deps: IngestDeps,
  filename: string,
  file: Buffer,
): Promise<DocumentRow> {
  if (file.length === 0) throw new AppError(400, 'EMPTY_FILE', 'The file is empty');
  const mimeType = detectMimeType(file);
  const document = await insertDocument(deps.db, filename, mimeType);
  // Not awaited on purpose. ingestDocument never throws: it records the result as the status.
  void ingestDocument(deps, document.id, file, mimeType);
  return document;
}
