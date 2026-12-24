import type { ZodType } from 'zod';

/**
 * sessionStorage keeps values for this browser tab until the tab closes, which is exactly
 * what restoring after a refresh needs. Reading or writing can throw (private modes, full
 * storage) and saved text may be stale or edited by hand, so every read is checked with a
 * Zod schema and every failure means "nothing saved" instead of a broken page.
 */
export function loadSession<T>(key: string, schema: ZodType<T>): T | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw === null) return undefined;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** Saves a value as JSON; undefined removes it. */
export function saveSession(key: string, value: unknown): void {
  try {
    if (value === undefined) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: the app still works, it only cannot restore after a refresh.
  }
}
