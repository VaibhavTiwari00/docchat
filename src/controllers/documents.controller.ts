import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { Db } from '../lib/db.js';
import { AppError } from '../lib/errors.js';
import { getDocument, uploadDocument } from '../services/documents.service.js';
import type { IngestDeps } from '../services/ingest.service.js';

const paramsSchema = z.object({ id: z.uuid() });

export function uploadController(deps: IngestDeps): RequestHandler {
  return async (req, res) => {
    if (!req.file) {
      throw new AppError(400, 'FILE_REQUIRED', 'Send one file in the "file" field');
    }
    const { id, filename, status } = await uploadDocument(
      deps,
      req.file.originalname,
      req.file.buffer,
    );
    // 202 Accepted: we have the file, but the work is not finished yet.
    res.status(202).json({ id, filename, status });
  };
}

export function getDocumentController(db: Db): RequestHandler {
  return async (req, res) => {
    const params = paramsSchema.safeParse(req.params);
    if (!params.success) throw new AppError(400, 'INVALID_ID', 'Document id must be a UUID');

    const { error, ...document } = await getDocument(db, params.data.id);
    res.json(error ? { ...document, error } : document);
  };
}
