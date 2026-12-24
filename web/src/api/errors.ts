/**
 * Every failed API call throws an ApiError that carries what the UI needs: the HTTP status
 * (0 when the server could not be reached at all), the API's error code and its message.
 * Screens turn it into words with describeError, so the same failure reads the same
 * everywhere and raw server text never reaches people unchecked.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** True for the error that fetch throws when its AbortController aborts it. */
export function isAbortError(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === 'AbortError';
}

export interface ErrorDescription {
  message: string;
  /** Whether doing the same thing again might work. */
  canRetry: boolean;
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** Turns any error into a short message for people, and says whether a retry makes sense. */
export function describeError(error: unknown): ErrorDescription {
  if (!(error instanceof ApiError)) {
    return { message: 'Something went wrong. Try again.', canRetry: true };
  }
  switch (error.code) {
    case 'OFFLINE':
      return { message: 'You’re offline. Reconnect, then try again.', canRetry: true };
    case 'NETWORK_ERROR':
      return {
        message: 'DocChat can’t be reached. Check your connection and try again.',
        canRetry: true,
      };
    case 'BAD_RESPONSE':
      return { message: 'The server sent an unexpected answer. Try again.', canRetry: true };
    case 'FILE_TOO_LARGE':
      // The API knows its own limit, so its message is the accurate one.
      return { message: sentence(error.message), canRetry: false };
    case 'EMPTY_FILE':
      return { message: 'This file is empty.', canRetry: false };
    case 'DOCUMENT_NOT_FOUND':
      return { message: 'This document is no longer available. Upload it again.', canRetry: false };
    case 'CONVERSATION_NOT_FOUND':
      return {
        message: 'This conversation is no longer available. Start a new chat.',
        canRetry: false,
      };
  }
  switch (error.status) {
    case 400:
      return { message: 'DocChat couldn’t accept that. Check it and try again.', canRetry: false };
    case 404:
      return { message: 'That couldn’t be found.', canRetry: false };
    case 409:
      return {
        message: 'The document is still being read. Try again in a moment.',
        canRetry: true,
      };
    case 413:
      return { message: 'That’s too large to send.', canRetry: false };
    case 415:
      return { message: 'Only PDF and plain text (.txt) files can be read.', canRetry: false };
    case 422:
      return { message: sentence(error.message), canRetry: false };
    case 429:
      return { message: 'Too many requests. Try again in a moment.', canRetry: true };
    case 502:
      return { message: 'The AI service didn’t respond. Try again.', canRetry: true };
  }
  return error.status >= 500
    ? { message: 'DocChat had a problem on its side. Try again.', canRetry: true }
    : { message: 'Something went wrong. Try again.', canRetry: true };
}
