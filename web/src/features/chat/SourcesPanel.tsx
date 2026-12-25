import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Source } from '../../api/types';
import { sources as copy } from '../../copy';
import { cx } from '../../lib/cx';
import styles from './SourcesPanel.module.css';

/** The API sends the first 200 characters of each passage. */
const SNIPPET_LENGTH = 200;
const PULSE_MS = 200;

/** Below 1100px the panel is a drawer (tablet) or a sheet (mobile); CSS draws which. */
const isDrawer = () => window.matchMedia?.('(max-width: 1099.98px)').matches ?? false;

interface Props {
  sources: Source[];
  selectedChunkId: string | null;
  onSelect: (chunkId: string) => void;
  /** Grows on every activation of a citation: open if needed, then focus the selected card. */
  focusRequest: number;
  question?: string;
}

/**
 * The sources of one answer as page cards. On desktop it is a column beside the thread;
 * below 1100px a "Sources (n)" toggle or a citation opens it as a drawer or bottom sheet,
 * which the close button, Escape, a press outside or Tab moving on closes again. The
 * selected card is kept by chunkId, not by position, and its whole snippet is marked.
 */
export function SourcesPanel({
  sources,
  selectedChunkId,
  onSelect,
  focusRequest,
  question,
}: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pulse, setPulse] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const handled = useRef(focusRequest);
  const togglePress = useRef(false);

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) {
      const target = opener.current?.isConnected ? opener.current : toggle.current;
      target?.focus();
    }
    opener.current = null;
  };

  // An activation: open as a drawer or sheet when that is the layout, then, after paint,
  // focus the selected card (or the heading), bring it into view and pulse it.
  useEffect(() => {
    if (handled.current === focusRequest) return;
    handled.current = focusRequest;
    const from = document.activeElement;
    const frame = requestAnimationFrame(() => {
      opener.current = from instanceof HTMLElement ? from : null;
      const drawer = isDrawer();
      if (drawer) flushSync(() => setOpen(true));
      const card = sheet.current?.querySelector<HTMLElement>('[aria-current="true"]');
      const target = card ?? (drawer ? heading.current : null);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView?.({ block: 'nearest' });
      if (card?.dataset.chunkId) setPulse(card.dataset.chunkId);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRequest]);

  useEffect(() => {
    if (!pulse) return;
    const timer = setTimeout(() => setPulse(null), PULSE_MS);
    return () => clearTimeout(timer);
  }, [pulse]);

  // A press outside closes the drawer and leaves focus where the press put it.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const openFromToggle = () => {
    opener.current = toggle.current;
    flushSync(() => setOpen(true));
    const card = sheet.current?.querySelector<HTMLElement>('[aria-current="true"]');
    (card ?? heading.current)?.focus({ preventScroll: true });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    if (open) {
      event.stopPropagation();
      close(true);
    } else if (opener.current?.isConnected && sheet.current?.contains(document.activeElement)) {
      // Inline on desktop: Escape goes back to the citation that brought the reader here.
      event.stopPropagation();
      opener.current.focus();
    }
  };

  // Tab moving out of the drawer closes it, except onto the toggle being pressed.
  const onBlur = (event: FocusEvent) => {
    const next = event.relatedTarget;
    if (!open || !(next instanceof Node) || sheet.current?.contains(next)) return;
    if (next === toggle.current && togglePress.current) return;
    setOpen(false);
  };

  return (
    <section
      ref={root}
      className={cx(styles.panel, open && styles.open)}
      aria-labelledby={`${id}-title`}
      onKeyDown={onKeyDown}
    >
      <button
        ref={toggle}
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={`${id}-sheet`}
        onPointerDown={() => {
          togglePress.current = true;
        }}
        onClick={() => {
          togglePress.current = false;
          if (open) close(false);
          else openFromToggle();
        }}
      >
        {copy.toggle(sources.length)}
      </button>

      <div ref={sheet} id={`${id}-sheet`} className={styles.sheet} onBlur={onBlur}>
        <div className={styles.head}>
          <h2 id={`${id}-title`} ref={heading} className={styles.title} tabIndex={-1}>
            {copy.heading}
          </h2>
          <button
            type="button"
            className={styles.close}
            aria-label={copy.close}
            onClick={() => close(true)}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        {question && sources.length > 0 && (
          <p className={styles.question}>{copy.forQuestion(question)}</p>
        )}
        {sources.length === 0 ? (
          <p className={styles.empty}>{copy.empty}</p>
        ) : (
          <ol className={styles.cards} role="list">
            {sources.map((source, i) => {
              const selected = source.chunkId === selectedChunkId;
              const snippet =
                source.snippet.length >= SNIPPET_LENGTH ? `${source.snippet}…` : source.snippet;
              return (
                <li
                  key={source.chunkId}
                  data-chunk-id={source.chunkId}
                  tabIndex={-1}
                  aria-label={copy.card(i + 1, source.page)}
                  aria-current={selected ? 'true' : undefined}
                  className={cx(
                    styles.card,
                    selected && styles.selected,
                    pulse === source.chunkId && styles.pulse,
                  )}
                  onClick={() => onSelect(source.chunkId)}
                >
                  <p className={styles.page}>{copy.page(source.page)}</p>
                  <blockquote className={styles.snippet}>
                    {selected ? <mark className={styles.mark}>{snippet}</mark> : snippet}
                  </blockquote>
                  <p className={styles.meta}>{copy.match(source.score)}</p>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
