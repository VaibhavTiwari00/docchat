import { env } from '../lib/env';

/**
 * Every API call goes through this one function, which has the same shape as fetch.
 * Normally it is fetch with the API's base URL in front of the path. In mock mode it is a
 * fake API that answers inside the browser. The mock is loaded with a dynamic import, and
 * because Vite writes the value of VITE_USE_MOCK into the build, a normal build drops that
 * branch: the mock's code does not ship to real users at all.
 */
export type Transport = (path: string, init?: RequestInit) => Promise<Response>;

export const transport: Transport =
  import.meta.env.VITE_USE_MOCK === 'true'
    ? async (path, init) => (await import('./mock/mockFetch')).mockFetch(path, init)
    : (path, init) => fetch(`${env.apiUrl}${path}`, init);
