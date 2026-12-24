import { z } from 'zod';
import { loadSession, saveSession } from '../../lib/storage';

const KEY = 'docchat.document';

const savedDocumentSchema = z.object({ id: z.string().min(1), filename: z.string() });
export type SavedDocument = z.infer<typeof savedDocumentSchema>;

/** The document this tab is working with, so a refresh can pick it up again. */
export const loadSavedDocument = () => loadSession(KEY, savedDocumentSchema);

/** Remembers the document; undefined forgets it. */
export const saveDocument = (document: SavedDocument | undefined) =>
  saveSession(KEY, document && { id: document.id, filename: document.filename });
