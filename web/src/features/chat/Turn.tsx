import { memo, useCallback, useRef, useState } from 'react';
import { Button } from '../../components/Button/Button';
import { Markdown } from '../../components/Markdown/Markdown';
import { cx } from '../../lib/cx';
import { AgentSteps, AnswerDetails } from './Activity';
import { searchedFor } from './activityText';
import type { Turn } from './chatReducer';
import { SourcesList } from './SourcesList';
import styles from './Turn.module.css';

interface Props {
  turn: Turn;
  isLast: boolean;
  onRetry: (turnId: string, question: string) => void;
}

/**
 * One question and its answer. memo makes React skip this component when its props are
 * unchanged, so while an answer streams only the streaming turn re-renders, not the whole
 * conversation. That works because the reducer keeps finished turns as the same objects.
 */
export const TurnView = memo(function TurnView({ turn, isLast, onRetry }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const sources = useRef<HTMLDivElement>(null);
  const streaming = turn.status === 'streaming';

  const toggle = useCallback(
    (chunkId: string) => setOpen((current) => (current === chunkId ? null : chunkId)),
    [],
  );

  const showSource = useCallback((i: number, chunkId: string) => {
    setOpen(chunkId);
    // Once React has shown the passage, take the reader to its chip, mid-screen so the
    // composer docked at the bottom cannot cover it.
    requestAnimationFrame(() => {
      const chip = sources.current?.querySelector<HTMLElement>(`[data-index="${i}"]`);
      chip?.focus({ preventScroll: true });
      chip?.scrollIntoView?.({ block: 'center' });
    });
  }, []);

  const renderCite = useCallback(
    (n: number) => {
      const source = turn.sources[n - 1];
      if (!source) return `[${n}]`;
      return (
        <button
          type="button"
          className={styles.cite}
          aria-label={`Source ${n}, page ${source.page}`}
          onClick={() => showSource(n - 1, source.chunkId)}
        >
          [{n}]
        </button>
      );
    },
    [turn.sources, showSource],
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
      <span className={styles.qmark} aria-hidden="true">
        Q
      </span>
      <header className={styles.ask}>
        <h2 className={styles.question}>
          <span className="visually-hidden">Question: </span>
          {turn.question}
        </h2>
        {searched && (
          <p className={styles.searched}>
            <span className={styles.searchedLabel}>
              <span aria-hidden="true">↳ </span>Searched for:
            </span>{' '}
            {searched}
          </p>
        )}
      </header>

      <span className={styles.amark} aria-hidden="true">
        A
      </span>
      <div className={styles.answer} aria-busy={streaming}>
        {pending && <p className={styles.pending}>{pending}</p>}
        {turn.answer && (
          <Markdown
            text={turn.answer}
            renderCite={renderCite}
            streaming={streaming}
            trailing={streaming ? <span className={styles.caret} aria-hidden="true" /> : null}
          />
        )}
        {working && <AgentSteps tools={turn.tools} />}
        {turn.done && <AnswerDetails turn={turn} done={turn.done} />}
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

      <div className={styles.sources} ref={sources}>
        <SourcesList sources={turn.sources} open={open} onToggle={toggle} />
      </div>
    </article>
  );
});
