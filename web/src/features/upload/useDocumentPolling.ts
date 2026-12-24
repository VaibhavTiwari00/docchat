import { useEffect, useEffectEvent, useState } from 'react';
import { useApi } from '../../api/apiContext';
import { ApiError, describeError } from '../../api/errors';
import type { DocumentInfo } from '../../api/types';

export const POLL_INTERVAL_MS = 1500;
const MAX_BACKOFF_MS = 15_000;

export type PollingState =
  { status: 'processing'; connection: 'ok' | 'retrying' } | { status: 'failed'; message: string };

/**
 * Asks the API for the document's status every 1.5 seconds until it is ready or failed.
 * Each request waits for the one before it (a chain of setTimeout calls, not setInterval),
 * so slow answers never pile up. Network trouble backs off (3 s, 6 s, ... up to 15 s), and
 * the browser's "online" event checks again at once. Unmounting aborts the request in
 * flight and clears the timer, so nothing keeps polling after the screen is gone.
 */
export function useDocumentPolling(
  id: string,
  onReady: (document: DocumentInfo) => void,
  intervalMs = POLL_INTERVAL_MS,
): PollingState {
  const api = useApi();
  const [state, setState] = useState<PollingState>({ status: 'processing', connection: 'ok' });
  const ready = useEffectEvent(onReady);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let inFlight = false;

    const poll = async () => {
      clearTimeout(timer);
      if (inFlight) return;
      inFlight = true;
      try {
        const document = await api.getDocument(id, controller.signal);
        failures = 0;
        if (document.status === 'ready') return ready(document);
        if (document.status === 'failed') {
          const message = document.error || 'This document could not be processed.';
          return setState({ status: 'failed', message });
        }
        setState((previous) =>
          previous.status === 'processing' && previous.connection === 'ok'
            ? previous
            : { status: 'processing', connection: 'ok' },
        );
      } catch (error) {
        if (controller.signal.aborted) return;
        // A 4xx answer (other than "too many requests") will not change by asking again.
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
          if (error.status !== 429) {
            return setState({ status: 'failed', message: describeError(error).message });
          }
        }
        failures += 1;
        setState({ status: 'processing', connection: 'retrying' });
      } finally {
        inFlight = false;
      }
      const delay = failures === 0 ? intervalMs : intervalMs * 2 ** failures;
      timer = setTimeout(poll, Math.min(delay, MAX_BACKOFF_MS));
    };

    void poll();
    window.addEventListener('online', poll);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener('online', poll);
    };
  }, [api, id, intervalMs]);

  return state;
}
