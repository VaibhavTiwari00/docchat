import { useEffect, useState } from 'react';
import type { DocumentInfo } from '../../api/types';
import { Button } from '../../components/Button/Button';
import { processing as copy, shell } from '../../copy';
import { cx } from '../../lib/cx';
import { errorText } from '../../lib/errorCopy';
import styles from './ProcessingScreen.module.css';
import { useDocumentPolling } from './useDocumentPolling';

/** How many grey text lines the page being read has; widths and timing are in the CSS. */
const LINE_COUNT = 8;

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

/** A page with grey text lines. While reading, a highlight steps down it line by line. */
function Page({ reading }: { reading: boolean }) {
  return (
    <div className={cx(styles.page, reading && styles.reading)} aria-hidden="true">
      {Array.from({ length: LINE_COUNT }, (_, i) => (
        <span key={i} className={styles.line} />
      ))}
    </div>
  );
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

  let status = restoring ? copy.restoring : copy.status;
  if (state.status === 'processing' && state.connection === 'retrying') status = copy.retrying;
  else if (elapsed >= 15) status = copy.slow;

  return (
    <section className={styles.screen} aria-labelledby="processing-title">
      {/* The document's name is the title; the status describes it for screen readers. */}
      <h1
        id="processing-title"
        className={styles.title}
        tabIndex={-1}
        aria-describedby="processing-status"
      >
        {document.filename}
      </h1>
      <div className={styles.layout}>
        <Page reading={state.status === 'processing'} />
        {state.status === 'failed' ? (
          <div className={styles.text}>
            <p id="processing-status" className={styles.status}>
              {copy.failed}
            </p>
            <p className={styles.error} role="alert">
              {errorText(state.message)}
            </p>
            <div className={styles.actions}>
              {onRetry && (
                <Button variant="primary" onClick={onRetry}>
                  {copy.retry}
                </Button>
              )}
              <Button variant={onRetry ? 'secondary' : 'primary'} onClick={onStartOver}>
                {shell.changeDocument}
              </Button>
            </div>
          </div>
        ) : (
          <div className={styles.text}>
            <p id="processing-status" className={styles.status} role="status">
              {status}
            </p>
            {elapsed > 0 && (
              <p className={styles.elapsed} aria-hidden="true">
                {copy.elapsed(elapsed)}
              </p>
            )}
            <div className={styles.actions}>
              <Button variant="quiet" onClick={onStartOver}>
                {shell.changeDocument}
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
