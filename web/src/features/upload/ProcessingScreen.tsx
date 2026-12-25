import { useEffect, useState, type CSSProperties } from 'react';
import type { DocumentInfo } from '../../api/types';
import { Button } from '../../components/Button/Button';
import { cx } from '../../lib/cx';
import styles from './ProcessingScreen.module.css';
import { useDocumentPolling } from './useDocumentPolling';

/** Widths of the placeholder lines in the "page" being read. */
const LINES = ['94%', '86%', '91%', '62%', '88%'];

interface Props {
  document: { id: string; filename: string };
  /** True after a page reload: the document may well be ready already. */
  restoring?: boolean;
  onReady: (document: DocumentInfo) => void;
  /** Uploads the same file again; missing when the file is no longer in memory. */
  onRetry?: () => void;
  onStartOver: () => void;
  pollIntervalMs?: number;
}

function useElapsedSeconds(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return seconds;
}

export function ProcessingScreen({
  document,
  restoring = false,
  onReady,
  onRetry,
  onStartOver,
  pollIntervalMs,
}: Props) {
  const state = useDocumentPolling(document.id, onReady, pollIntervalMs);
  const elapsed = useElapsedSeconds(state.status === 'processing');

  if (state.status === 'failed') {
    return (
      <section className={styles.screen} aria-labelledby="processing-title">
        <p className={cx(styles.kicker, styles.kickerFailed)}>02 · Indexing stopped</p>
        <h1 id="processing-title" className={styles.title} tabIndex={-1}>
          This document couldn&rsquo;t be read
        </h1>
        <p className={styles.file}>{document.filename}</p>
        <p className={styles.error} role="alert">
          {state.message}
        </p>
        <div className={styles.actions}>
          {onRetry && (
            <Button variant="primary" onClick={onRetry}>
              Try again
            </Button>
          )}
          <Button variant={onRetry ? 'secondary' : 'primary'} onClick={onStartOver}>
            Upload a different file
          </Button>
        </div>
      </section>
    );
  }

  let status = 'Splitting the text into passages and indexing what each one means.';
  if (state.connection === 'retrying') status = 'Lost the connection to DocChat. Trying again…';
  else if (elapsed >= 15) status = 'Still reading. Long documents can take up to a minute.';

  return (
    <section className={styles.screen} aria-labelledby="processing-title">
      <p className={styles.kicker}>02 · Indexing</p>
      <h1 id="processing-title" className={styles.title} tabIndex={-1}>
        {restoring ? 'Opening your document…' : 'Reading your document…'}
      </h1>
      <p className={styles.file}>
        {document.filename}
        {elapsed > 0 && <span aria-hidden="true"> · {elapsed} s</span>}
      </p>
      <div className={styles.page} aria-hidden="true">
        {LINES.map((width, i) => (
          <span
            key={i}
            className={styles.line}
            style={{ '--w': width, '--i': i } as CSSProperties}
          />
        ))}
      </div>
      <p
        className={cx(styles.status, state.connection === 'retrying' && styles.warning)}
        role="status"
      >
        {status}
      </p>
      <div className={styles.actions}>
        <Button variant="quiet" onClick={onStartOver}>
          Upload a different file
        </Button>
      </div>
    </section>
  );
}
