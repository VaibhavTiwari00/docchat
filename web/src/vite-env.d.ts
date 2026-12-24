// Types for the VITE_ settings the app reads; lib/env.ts validates them.
interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_USE_MOCK?: string;
  readonly VITE_MAX_UPLOAD_MB?: string;
}
