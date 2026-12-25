import { describe, expect, it } from 'vitest';
import { ApiError, describeError } from '../api/errors';
import { errors } from '../copy';
import { errorText } from './errorCopy';

const messageFor = (status: number) =>
  describeError(new ApiError(status, 'HTTP_ERROR', '')).message;

describe('errorText', () => {
  it.each([
    [409, errors.stillReading],
    [413, errors.tooLarge],
    [415, errors.unsupportedType],
    [429, errors.tooManyRequests],
    [502, errors.aiUnavailable],
  ])('shows the copy for a %i failure', (status, copy) => {
    expect(errorText(messageFor(status))).toBe(copy);
  });

  it('keeps any other message as it is', () => {
    const offline = describeError(new ApiError(0, 'OFFLINE', '')).message;
    expect(errorText(offline)).toBe(offline);
    expect(errorText('This file is empty.')).toBe('This file is empty.');
  });
});
