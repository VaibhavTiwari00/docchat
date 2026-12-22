export interface RetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  /** When this signal is aborted, nobody waits for the answer, so we stop retrying. */
  signal?: AbortSignal;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 429 means too many requests, 5xx means the provider failed: both may work if we wait. */
const isRetryable = (status: number) => status === 429 || status >= 500;

/**
 * Calls send() again after a network error, a 429 or a 5xx.
 * Exponential backoff doubles the wait each time, so a busy provider can recover.
 * After the last try it returns the failed response, or throws the network error.
 */
export async function fetchWithRetry(
  send: () => Promise<Response>,
  { maxRetries, baseDelayMs, signal }: RetryOptions,
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const isLast = attempt >= maxRetries;
    try {
      const response = await send();
      if (isLast || !isRetryable(response.status)) return response;
      await response.body?.cancel();
    } catch (err) {
      if (isLast || signal?.aborted) throw err;
    }
    await sleep(baseDelayMs * 2 ** attempt);
  }
}
