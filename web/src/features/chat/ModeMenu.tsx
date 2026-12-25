import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import type { AskMode } from '../../api/types';
import styles from './ModeMenu.module.css';

const MODES: { value: AskMode; label: string; description: string }[] = [
  { value: 'simple', label: 'Simple', description: 'One search, fastest.' },
  {
    value: 'agent',
    label: 'Agent',
    description: 'Can search more than once, read whole pages and calculate; slower.',
  },
];

interface Props {
  mode: AskMode;
  onChange: (mode: AskMode) => void;
}

/**
 * A disclosure: a button that shows and hides a small panel, here with the answer mode as
 * two radio buttons. Unlike a dialog it holds nothing captive. Escape closes it and puts
 * focus back on the button; a press outside it, or Tab moving on, simply closes it. It is
 * built by hand because the browser's Popover API is missing in Safari 16. Picking with a
 * click or tap closes the panel, while arrow keys keep it open to compare the options.
 */
export function ModeMenu({ mode, onChange }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // True between a press inside the panel and the click it causes.
  const pointerChoice = useRef(false);
  const current = MODES.find((option) => option.value === mode) ?? MODES[0];

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  };

  // Opening moves focus to the chosen option, so the arrow keys switch modes at once.
  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
  }, [open]);

  // A press anywhere outside closes the panel and leaves focus where the press put it.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent) => {
    pointerChoice.current = false;
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      close(true);
    }
  };

  // Tab moving past the panel closes it. A null relatedTarget is a click on something that
  // takes no focus, which the outside-press listener handles; Safari gives buttons no focus.
  const onBlur = (event: FocusEvent) => {
    const next = event.relatedTarget;
    if (open && next instanceof Node && !root.current?.contains(next)) setOpen(false);
  };

  const choose = (value: AskMode) => {
    onChange(value);
    if (pointerChoice.current) {
      pointerChoice.current = false;
      close(true);
    }
  };

  return (
    <div ref={root} className={styles.menu} onKeyDown={onKeyDown} onBlur={onBlur}>
      <button
        ref={trigger}
        type="button"
        className={styles.trigger}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => (open ? close(true) : setOpen(true))}
      >
        <span className={styles.term} aria-hidden="true">
          Mode
        </span>
        {/* Read as "Answer mode: Simple". The space sits outside the spans: names drop
            spaces at the edges of an element. */}
        <span className="visually-hidden">Answer mode:</span>{' '}
        <span className={styles.value}>{current?.label}</span>
        <span className={styles.caret} aria-hidden="true" />
      </button>

      <div
        ref={panel}
        id={`${id}-panel`}
        className={styles.panel}
        hidden={!open}
        onPointerDown={() => {
          pointerChoice.current = true;
        }}
      >
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Answer mode</legend>
          {MODES.map((option) => (
            <label key={option.value} className={styles.option}>
              <input
                type="radio"
                className={styles.radio}
                name={`${id}-mode`}
                value={option.value}
                checked={mode === option.value}
                // The whole block is the click target; the name and the description are
                // read separately.
                aria-labelledby={`${id}-${option.value}-name`}
                aria-describedby={`${id}-${option.value}-description`}
                onChange={() => choose(option.value)}
                // A click on the option already chosen changes nothing, but still closes.
                onClick={() => choose(option.value)}
              />
              <span className={styles.text}>
                <span id={`${id}-${option.value}-name`} className={styles.name}>
                  {option.label}
                </span>
                <span id={`${id}-${option.value}-description`} className={styles.description}>
                  {option.description}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      </div>
    </div>
  );
}
