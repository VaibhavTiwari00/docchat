import { useId } from 'react';
import type { Source } from '../../api/types';
import styles from './SourcesList.module.css';

/** The API sends the first 200 characters of each passage. */
const SNIPPET_LENGTH = 200;

interface Props {
  sources: Source[];
  /** chunkId of the source whose passage is showing, or null. */
  open: string | null;
  onToggle: (chunkId: string) => void;
}

/**
 * The passages an answer is based on, as "Page N" chips. Each chip is a disclosure button:
 * aria-expanded tells screen readers whether its passage is showing, and aria-controls
 * points to that passage. The parent owns which one is open, so a citation like [1] in
 * the answer can open its source too. It is kept by chunkId, not by position, so when a
 * retried answer brings different passages, no unrelated one pops open in its place.
 */
export function SourcesList({ sources, open, onToggle }: Props) {
  const id = useId();
  if (sources.length === 0) return null;

  return (
    <div className={styles.sources}>
      <p className={styles.label} id={`${id}-label`}>
        Sources
      </p>
      <ul className={styles.chips} role="list" aria-labelledby={`${id}-label`}>
        {sources.map((source, i) => (
          <li key={source.chunkId}>
            <button
              type="button"
              id={`${id}-chip-${i}`}
              data-index={i}
              className={styles.chip}
              aria-expanded={open === source.chunkId}
              aria-controls={`${id}-panel-${i}`}
              onClick={() => onToggle(source.chunkId)}
            >
              <span className={styles.number}>[{i + 1}]</span> Page {source.page}
            </button>
          </li>
        ))}
      </ul>
      {sources.map((source, i) => (
        <div
          key={source.chunkId}
          id={`${id}-panel-${i}`}
          role="region"
          aria-labelledby={`${id}-chip-${i}`}
          className={styles.panel}
          hidden={open !== source.chunkId}
        >
          <blockquote className={styles.snippet}>
            {source.snippet}
            {source.snippet.length >= SNIPPET_LENGTH && '…'}
          </blockquote>
          <p className={styles.meta}>
            Page {source.page} · match {source.score.toFixed(2)}
          </p>
        </div>
      ))}
    </div>
  );
}
