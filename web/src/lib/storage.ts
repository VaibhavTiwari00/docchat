import type { ZodType } from 'zod';

/**
 * Browsers keep small values for a site in two stores. sessionStorage lasts as long as the
 * tab, which suits what a refresh should bring back. localStorage lasts across visits,
 * which suits preferences. Reading or writing either can throw (private modes, full
 * storage, blocked cookies) and saved text may be stale or edited by hand, so every read
 * is checked with a Zod schema and every failure means "nothing saved", not a broken page.
 */
type Area = 'sessionStorage' | 'localStorage';

function load<T>(area: Area, key: string, schema: ZodType<T>): T | undefined {
  try {
    const raw = window[area].getItem(key);
    if (raw === null) return undefined;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function save(area: Area, key: string, value: unknown): void {
  try {
    if (value === undefined) window[area].removeItem(key);
    else window[area].setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: the app still works, it only cannot remember this.
  }
}

/** Reads a value saved for this tab. */
export const loadSession = <T>(key: string, schema: ZodType<T>) =>
  load('sessionStorage', key, schema);

/** Saves a value for this tab as JSON; undefined removes it. */
export const saveSession = (key: string, value: unknown) => save('sessionStorage', key, value);

/** Reads a value saved across visits. */
export const loadLocal = <T>(key: string, schema: ZodType<T>) => load('localStorage', key, schema);

/** Saves a value across visits as JSON; undefined removes it. */
export const saveLocal = (key: string, value: unknown) => save('localStorage', key, value);
