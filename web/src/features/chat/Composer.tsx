import { useId, useState, type KeyboardEvent, type RefObject } from 'react';
import type { AskMode } from '../../api/types';
import { Button } from '../../components/Button/Button';
import { cx } from '../../lib/cx';
import styles from './Composer.module.css';
import { ModeMenu } from './ModeMenu';

/** The API accepts questions of 3 to 1,000 characters. */
export const MIN_QUESTION = 3;
export const MAX_QUESTION = 1000;

interface Props {
  streaming: boolean;
  offline: boolean;
  /** Not ready for a question yet, e.g. while an earlier chat is being restored. */
  waiting?: boolean;
  mode: AskMode;
  onModeChange: (mode: AskMode) => void;
  onAsk: (question: string) => void;
  onStop: () => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}

export function Composer({
  streaming,
  offline,
  waiting = false,
  mode,
  onModeChange,
  onAsk,
  onStop,
  inputRef,
}: Props) {
  const id = useId();
  const [value, setValue] = useState('');
  const question = value.trim();
  const canSend = !streaming && !offline && !waiting && question.length >= MIN_QUESTION;

  const send = () => {
    if (!canSend) return;
    onAsk(question);
    setValue('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends and Shift+Enter makes a new line. While an input method (IME) is
    // composing, as when typing Hindi or Chinese, Enter confirms a word and must not send.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    } else if (event.key === 'Escape' && streaming) {
      onStop();
    }
  };

  let hint = '';
  if (offline) hint = 'You’re offline';
  else if (value && question.length < MIN_QUESTION) hint = `At least ${MIN_QUESTION} characters`;

  return (
    <form
      className={styles.composer}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <div className={styles.box}>
        <label htmlFor={`${id}-input`} className="visually-hidden">
          Your question
        </label>
        {/* Read-only rather than disabled while busy, so keyboard focus can stay here. */}
        <textarea
          id={`${id}-input`}
          ref={inputRef}
          data-autofocus
          className={styles.input}
          value={value}
          rows={2}
          maxLength={MAX_QUESTION}
          enterKeyHint="send"
          readOnly={streaming || waiting}
          placeholder="Ask about this document…"
          aria-describedby={`${id}-count`}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className={styles.bar}>
          <p
            id={`${id}-count`}
            className={cx(styles.count, value.length > MAX_QUESTION - 100 && styles.near)}
          >
            {value.length} / {MAX_QUESTION}
            <span className="visually-hidden"> characters</span>
            {hint && <span className={styles.hint}> · {hint}</span>}
          </p>
          <div className={styles.controls}>
            <ModeMenu mode={mode} onChange={onModeChange} />
            {streaming ? (
              <Button onClick={onStop}>Stop</Button>
            ) : (
              <Button type="submit" variant="primary" disabled={!canSend}>
                Ask
              </Button>
            )}
          </div>
        </div>
      </div>
      <p className={styles.help} aria-hidden="true">
        Enter to send · Shift+Enter for a new line · Esc to stop
      </p>
    </form>
  );
}
