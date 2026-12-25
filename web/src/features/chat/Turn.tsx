import { memo, useCallback } from 'react';
import { Button } from '../../components/Button/Button';
import { Markdown } from '../../components/Markdown/Markdown';
import { sources as sourcesCopy } from '../../copy';
import { cx } from '../../lib/cx';
import { AgentSteps, AnswerDetails } from './Activity';
import { searchedFor } from './activityText';
import type { Turn } from './chatReducer';
import styles from './Turn.module.css';

interface Props {
  turn: Turn;
  isLast: boolean;
  onRetry: (turnId: string, question: string) => void;
  /** chunkId of this answer's source selected in the sources panel, or null. */
  selectedChunkId: string | null;
  /** A citation was focused (activate false: preview) or clicked (activate true). */
  onCite: (turnId: string, chunkId: string, activate: boolean) => void;
  /** Opens the sources drawer or sheet on this answer (tablet and mobile). */
  onShowSources: (turnId: string) => void;
}

/**
 * One question and its answer. memo makes React skip this component when its props are
 * unchanged, so while an answer streams only the streaming turn re-renders, not the whole
 * conversation. That works because the reducer keeps finished turns as the same objects.
 */
export const TurnView = memo(function TurnView({
  turn,
  isLast,
  onRetry,
  selectedChunkId,
  onCite,
  onShowSources,
}: Props) {
  const streaming = turn.status === 'streaming';

  // A citation previews its source on focus and opens it on click (Enter clicks a button).
  const renderCite = useCallback(
    (n: number) => {
      const source = turn.sources[n - 1];
      if (!source) return `[${n}]`;
      return (
        <button
          type="button"
          className={styles.cite}
          aria-label={sourcesCopy.card(n, source.page)}
          data-selected={source.chunkId === selectedChunkId || undefined}
          onFocus={() => onCite(turn.id, source.chunkId, false)}
          onClick={() => onCite(turn.id, source.chunkId, true)}
        >
          {n}
        </button>
      );
    },
    [turn.id, turn.sources, selectedChunkId, onCite],
  );

  // Before the first words arrive, say what is happening. Agent turns show their steps.
  const working = streaming && turn.tools.length > 0;
  let pending = null;
  if (streaming && !turn.answer && !working) {
    pending =
      turn.sources.length > 0
        ? `Reading ${turn.sources.length} ${turn.sources.length === 1 ? 'passage' : 'passages'}…`
        : 'Searching the document…';
  }
  const searched = searchedFor(turn);

  return (
    <article className={styles.turn}>
      <header className={styles.ask}>
        <h2 className={styles.question}>
          <span className="visually-hidden">Question: </span>
          {turn.question}
        </h2>
        {searched && <p className={styles.searched}>Searched for: {searched}</p>}
      </header>

      <div className={styles.answer} aria-busy={streaming}>
        {pending && <p className={styles.pending}>{pending}</p>}
        {turn.answer && (
          <Markdown text={turn.answer} renderCite={renderCite} streaming={streaming} />
        )}
        {working && <AgentSteps tools={turn.tools} />}
        {turn.status === 'stopped' && <p className={styles.note}>Stopped.</p>}
        {turn.status === 'unanswered' && (
          <div className={styles.unanswered}>
            <p className={styles.note}>No answer was saved for this question.</p>
            {isLast && (
              <Button variant="quiet" onClick={() => onRetry(turn.id, turn.question)}>
                Ask again
              </Button>
            )}
          </div>
        )}
        {turn.error && (
          <div className={cx(styles.problem, turn.status === 'interrupted' && styles.warning)}>
            <p>{turn.error.message}</p>
            {isLast && turn.error.canRetry && (
              <Button onClick={() => onRetry(turn.id, turn.question)}>Retry</Button>
            )}
          </div>
        )}
      </div>

      {(turn.sources.length > 0 || turn.done) && (
        <footer className={styles.footer}>
          {turn.sources.length > 0 && (
            <ul className={styles.numbers} role="list">
              {turn.sources.map((source, i) => (
                <li key={source.chunkId}>
                  <button
                    type="button"
                    className={styles.number}
                    aria-label={sourcesCopy.show(i + 1, source.page)}
                    data-selected={source.chunkId === selectedChunkId || undefined}
                    onClick={() => onCite(turn.id, source.chunkId, true)}
                  >
                    {i + 1}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {turn.done && <AnswerDetails turn={turn} done={turn.done} />}
          {turn.sources.length > 0 && (
            <button
              type="button"
              className={styles.showSources}
              onClick={() => onShowSources(turn.id)}
            >
              {sourcesCopy.toggle(turn.sources.length)}
            </button>
          )}
        </footer>
      )}
    </article>
  );
});
