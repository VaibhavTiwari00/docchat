import { ApiError, describeError } from '../api/errors';
import { errors } from '../copy';

/*
 * The API layer (src/api/errors.ts) turns every failure into a message, and the hooks keep
 * only that message, not the HTTP status behind it. The restyle's copy words some of those
 * messages differently, but the API layer is outside the restyle's scope. So this file
 * asks describeError for its message at each status the copy covers, and maps that exact
 * message to the copy's wording. If describeError's wording changes one day, the map
 * follows it automatically, because it is built from describeError itself.
 */
const COPY_BY_STATUS: Record<number, string> = {
  409: errors.stillReading,
  413: errors.tooLarge,
  415: errors.unsupportedType,
  429: errors.tooManyRequests,
  502: errors.aiUnavailable,
};

const BY_MESSAGE = new Map(
  Object.entries(COPY_BY_STATUS).map(([status, text]) => [
    describeError(new ApiError(Number(status), 'HTTP_ERROR', '')).message,
    text,
  ]),
);

/** The words to show for an error message from the hooks: the copy's wording where it has one. */
export function errorText(message: string): string {
  return BY_MESSAGE.get(message) ?? message;
}
