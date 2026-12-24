import type { ZodType } from 'zod';
import { ApiError, isAbortError } from './errors';
import type { Transport } from './transport';
import {
  apiErrorBodySchema,
  documentInfoSchema,
  uploadedDocumentSchema,
  type DocumentInfo,
  type UploadedDocument,
} from './types';

/**
 * The typed API client. It receives the transport as a parameter instead of importing it,
 * the same "dependency injection" the backend uses for its services: tests pass the mock
 * API (or any function shaped like fetch), so no test ever reaches a real server.
 * Every method returns checked data or throws an ApiError.
 */
export function createApi(transport: Transport) {
  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    let res: Response;
    try {
      res = await transport(path, init);
    } catch (error) {
      if (isAbortError(error)) throw error;
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      throw new ApiError(0, offline ? 'OFFLINE' : 'NETWORK_ERROR', 'Could not reach the server');
    }
    if (!res.ok) throw await toApiError(res);
    return res;
  }

  async function readJson<T>(res: Response, schema: ZodType<T>): Promise<T> {
    const parsed = schema.safeParse(await res.json().catch(() => undefined));
    if (!parsed.success) {
      throw new ApiError(res.status, 'BAD_RESPONSE', 'The server sent an unexpected response');
    }
    return parsed.data;
  }

  return {
    /** POST /documents: starts processing and answers at once with status "processing". */
    async uploadDocument(file: File, signal?: AbortSignal): Promise<UploadedDocument> {
      const body = new FormData();
      body.append('file', file);
      const res = await request('/documents', { method: 'POST', body, signal });
      return readJson(res, uploadedDocumentSchema);
    },

    /** GET /documents/:id: the current processing status. */
    async getDocument(id: string, signal?: AbortSignal): Promise<DocumentInfo> {
      const res = await request(`/documents/${encodeURIComponent(id)}`, {
        signal,
        cache: 'no-store',
      });
      return readJson(res, documentInfoSchema);
    },
  };
}

export type Api = ReturnType<typeof createApi>;

/** Reads the API's { error: { code, message } } body; anything else becomes HTTP_ERROR. */
async function toApiError(res: Response): Promise<ApiError> {
  const body = apiErrorBodySchema.safeParse(await res.json().catch(() => undefined));
  if (body.success) return new ApiError(res.status, body.data.error.code, body.data.error.message);
  return new ApiError(res.status, 'HTTP_ERROR', `Request failed with status ${res.status}`);
}
