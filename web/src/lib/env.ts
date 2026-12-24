import { z } from 'zod';

/**
 * Vite only exposes settings whose names start with VITE_, and it copies their values into
 * the built JavaScript. Anyone can read them in the browser, so they must never hold
 * secrets such as API keys. They are checked once here: the rest of the app gets typed
 * values, and a wrong setting fails at start-up with a clear message instead of later.
 */
const envSchema = z.object({
  VITE_API_URL: z.union([z.literal(''), z.url()]).default(''),
  VITE_USE_MOCK: z.enum(['true', 'false']).default('false'),
  VITE_MAX_UPLOAD_MB: z.coerce.number().positive().default(10),
});

const result = envSchema.safeParse(import.meta.env);
if (!result.success) {
  throw new Error(`Invalid web settings:\n${z.prettifyError(result.error)}`);
}

export const env = {
  /** API origin without a trailing slash; empty means the page's own origin. */
  apiUrl: result.data.VITE_API_URL.replace(/\/+$/, ''),
  useMock: result.data.VITE_USE_MOCK === 'true',
  maxUploadMb: result.data.VITE_MAX_UPLOAD_MB,
  maxUploadBytes: result.data.VITE_MAX_UPLOAD_MB * 1024 * 1024,
} as const;
