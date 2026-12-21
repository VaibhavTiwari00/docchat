import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { getDocumentController, uploadController } from '../controllers/documents.controller.js';
import { AppError } from '../lib/errors.js';
import type { IngestDeps } from '../services/ingest.service.js';

/** Reads one uploaded file into memory and turns multer's errors into our error format. */
function uploadFile(maxUploadMb: number): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadMb * 1024 * 1024, files: 1 },
    defParamCharset: 'utf8',
  }).single('file');

  return (req, res, next) => {
    upload(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError(413, 'FILE_TOO_LARGE', `The file is larger than ${maxUploadMb} MB`),
        );
      }
      return next(new AppError(400, 'INVALID_UPLOAD', 'Could not read the upload', { cause: err }));
    });
  };
}

export function documentsRouter(deps: IngestDeps, maxUploadMb: number): Router {
  const router = Router();
  router.post('/documents', uploadFile(maxUploadMb), uploadController(deps));
  router.get('/documents/:id', getDocumentController(deps.db));
  return router;
}
