import { useId, useState, type KeyboardEvent, type RefObject } from 'react';
import { Button } from '../../components/Button/Button';
import { composer as copy } from '../../copy';
import { cx } from '../../lib/cx';
import styles from './Composer.module.css';

/** The API accepts questions of 3 to 1,000 characters. */
export const MIN_QUESTION = 3;
export const MAX_QUESTION = 1000;
/** The character count appears from here on, as the limit gets close. */
const COUNT_FROM = 800;

interface Props {
  streaming: boolean;
  offline: boolean;
  /** Not ready for a question yet, e.g. while an earlier chat is being restored. */
  waiting?: boolean;
  onAsk: (question: string) => void;
  onStop: () => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}

export function Composer({ streaming, offline, waiting = false, onAsk, onStop, inputRef }: Props) {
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
          placeholder={copy.placeholder}
          aria-describedby={hint ? `${id}-count ${id}-hint` : `${id}-count`}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className={styles.bar}>
          <div className={styles.status}>
            {/* The count shows from 800 characters; below that only screen readers get it. */}
            <p
              id={`${id}-count`}
              className={cx(
                value.length < COUNT_FROM && 'visually-hidden',
                value.length > MAX_QUESTION - 100 && styles.near,
              )}
            >
              {value.length} / {MAX_QUESTION}
              <span className="visually-hidden"> characters</span>
            </p>
            {hint && (
              <p id={`${id}-hint`} className={styles.hint}>
                {hint}
              </p>
            )}
          </div>
          <div className={styles.controls}>
            {streaming ? (
              <Button onClick={onStop}>{copy.stop}</Button>
            ) : (
              <Button type="submit" variant="primary" disabled={!canSend}>
                {copy.ask}
              </Button>
            )}
          </div>
        </div>
      </div>
      <p className={styles.help} aria-hidden="true">
        Enter to send, Shift+Enter for a new line, Esc to stop
      </p>
    </form>
  );
}
