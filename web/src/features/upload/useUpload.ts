import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '../../api/apiContext';
import { describeError } from '../../api/errors';
import type { UploadedDocument } from '../../api/types';
import { env } from '../../lib/env';
import { validateFile } from './validateFile';

export type UploadState =
  | { status: 'idle' }
  | { status: 'uploading'; file: File }
  | { status: 'error'; message: string; canRetry: boolean; file?: File };

interface Options {
  /** A file to upload as soon as the screen opens: a retry from the processing screen. */
  initialFile?: File;
  /** A problem to show as the screen opens, such as a document that no longer exists. */
  initialError?: string;
  onUploaded: (document: UploadedDocument, file: File) => void;
}

/**
 * The upload as a small state machine: idle, uploading or error. Each upload gets its own
 * AbortController, and Cancel, a newer upload or leaving the screen aborts the request in
 * flight, so a late answer can never change a screen that has already moved on.
 */
export function useUpload({ initialFile, initialError, onUploaded }: Options) {
  const api = useApi();
  const [state, setState] = useState<UploadState>(() => {
    if (initialFile) return { status: 'uploading', file: initialFile };
    if (initialError) return { status: 'error', message: initialError, canRetry: false };
    return { status: 'idle' };
  });
  const controller = useRef<AbortController | null>(null);

  /** Uploads the file. Resolves to the error state to show, or null when there is none. */
  const send = useCallback(
    async (file: File): Promise<UploadState | null> => {
      controller.current?.abort();
      const current = new AbortController();
      controller.current = current;
      try {
        onUploaded(await api.uploadDocument(file, current.signal), file);
        return null;
      } catch (error) {
        return current.signal.aborted ? null : { status: 'error', file, ...describeError(error) };
      }
    },
    [api, onUploaded],
  );

  const upload = useCallback(
    (file: File) => {
      const problem = validateFile(file, env.maxUploadBytes);
      if (problem) {
        controller.current?.abort();
        setState({ status: 'error', message: problem, canRetry: false });
        return;
      }
      setState({ status: 'uploading', file });
      void send(file).then((next) => {
        if (next) setState(next);
      });
    },
    [send],
  );

  const cancel = useCallback(() => {
    controller.current?.abort();
    setState({ status: 'idle' });
  }, []);

  const reject = useCallback((message: string) => {
    setState({ status: 'error', message, canRetry: false });
  }, []);

  useEffect(() => {
    if (!initialFile) return;
    void send(initialFile).then((next) => {
      if (next) setState(next);
    });
  }, [initialFile, send]);

  // Leaving the screen stops an upload in flight.
  useEffect(() => () => controller.current?.abort(), []);

  return { state, upload, cancel, reject };
}
