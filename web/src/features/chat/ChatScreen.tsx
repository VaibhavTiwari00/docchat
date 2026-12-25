import { useCallback, useRef } from 'react';
import type { DocumentInfo } from '../../api/types';
import { Button } from '../../components/Button/Button';
import { useOnline } from '../../hooks/useOnline';
import { useStickToBottom } from '../../hooks/useStickToBottom';
import { parseMarkdown, toPlainText } from '../../lib/markdown';
import { progressAnnouncement } from './activityText';
import { useAnswerMode } from './answerMode';
import styles from './ChatScreen.module.css';
import type { Turn } from './chatReducer';
import { Composer } from './Composer';
import { DocumentBar } from './DocumentBar';
import { TurnView } from './Turn';
import { useChat, type RestoreState } from './useChat';

const SUGGESTIONS = [
  'Summarize this document in five points',
  'What are the key dates and deadlines?',
  'Who is this document written for?',
];

const CHAT_GONE = 'Your earlier chat is no longer available.';
const RESTORE_FAILED = 'Your earlier chat couldn’t be loaded.';

/** What the screen reader live region says: restore news first, then the latest answer. */
function announce(turn: Turn | undefined, restore: RestoreState): string {
  if (restore.status === 'gone') return CHAT_GONE;
  if (restore.status === 'failed') return `${RESTORE_FAILED} ${restore.message}`;
  if (!turn) return '';
  if (turn.restored) return 'Your earlier chat is back.';
  switch (turn.status) {
    case 'streaming':
      return progressAnnouncement(turn);
    case 'done':
      return `Answer: ${toPlainText(parseMarkdown(turn.answer))}`;
    case 'stopped':
      return 'Answer stopped.';
    default:
      return turn.error?.message ?? '';
  }
}

/**
 * Moves keyboard focus back to the question box. On a touch screen that would pop the
 * on-screen keyboard up over the answer the reader is about to read, so there it stays put.
 * Test environments without matchMedia count as mouse-and-keyboard.
 */
function refocus(input: HTMLTextAreaElement | null) {
  const touch = typeof window.matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (!touch) input?.focus();
}

interface Props {
  document: DocumentInfo;
  onNewDocument: () => void;
  /** The document was deleted on the server; the message says so on the upload screen. */
  onDocumentGone?: (message: string) => void;
}

export function ChatScreen({ document, onNewDocument, onDocumentGone }: Props) {
  const { state, restore, ask, retry, stop, newChat, retryRestore, dismissNotice } = useChat(
    document.id,
    { onDocumentGone },
  );
  const [mode, setMode] = useAnswerMode();
  const online = useOnline();
  const input = useRef<HTMLTextAreaElement>(null);
  const { away, toBottom } = useStickToBottom(state.turns);
  const last = state.turns.at(-1);
  const streaming = last?.status === 'streaming';
  const title = `Questions and answers about ${document.filename}`;

  const handleAsk = useCallback(
    (question: string) => {
      ask(question, mode);
      toBottom();
      refocus(input.current);
    },
    [ask, mode, toBottom],
  );

  // Stop, Retry and New chat remove or disable the button just pressed, which would drop
  // keyboard focus on the page itself; it moves back to the question box instead.
  const handleStop = useCallback(() => {
    stop();
    refocus(input.current);
  }, [stop]);

  const handleRetry = useCallback(
    (turnId: string, question: string) => {
      retry(turnId, question, mode);
      refocus(input.current);
    },
    [retry, mode],
  );

  const handleNewChat = useCallback(() => {
    newChat();
    refocus(input.current);
  }, [newChat]);

  const handleRetryRestore = () => {
    retryRestore();
    refocus(input.current);
  };

  const handleDismiss = () => {
    dismissNotice();
    refocus(input.current);
  };

  let body;
  if (restore.status === 'loading') {
    body = (
      <section className={styles.conversation} aria-labelledby="chat-title" aria-busy="true">
        <h1 id="chat-title" className="visually-hidden" tabIndex={-1}>
          {title}
        </h1>
        <p className={styles.restoring}>Opening your earlier chat…</p>
      </section>
    );
  } else if (restore.status === 'failed') {
    body = (
      <section className={styles.conversation} aria-labelledby="chat-title">
        <h1 id="chat-title" className="visually-hidden" tabIndex={-1}>
          {title}
        </h1>
        <div className={styles.problem}>
          <p>
            <strong>{RESTORE_FAILED}</strong> {restore.message}
          </p>
          <div className={styles.problemActions}>
            <Button onClick={handleRetryRestore}>Try again</Button>
            <Button variant="quiet" onClick={handleNewChat}>
              Start a new chat
            </Button>
          </div>
        </div>
      </section>
    );
  } else if (state.turns.length === 0) {
    body = (
      <section className={styles.empty} aria-labelledby="chat-title">
        {restore.status === 'gone' && (
          <div className={styles.notice}>
            <p>{CHAT_GONE}</p>
            <Button variant="quiet" onClick={handleDismiss}>
              Dismiss
            </Button>
          </div>
        )}
        <h1 id="chat-title" className={styles.title} tabIndex={-1}>
          What do you want to know?
        </h1>
        <p className={styles.lede}>
          Answers come only from this document, and every claim points to its page.
        </p>
        <p className={styles.tryLabel} id="suggestions-label">
          Try asking
        </p>
        <ul className={styles.suggestions} role="list" aria-labelledby="suggestions-label">
          {SUGGESTIONS.map((suggestion) => (
            <li key={suggestion}>
              <button
                type="button"
                className={styles.suggestion}
                disabled={!online}
                onClick={() => handleAsk(suggestion)}
              >
                {suggestion}
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  } else {
    body = (
      <section className={styles.conversation} aria-labelledby="chat-title">
        <h1 id="chat-title" className="visually-hidden" tabIndex={-1}>
          {title}
        </h1>
        {state.turns.map((turn, i) => (
          <TurnView
            key={turn.id}
            turn={turn}
            isLast={i === state.turns.length - 1}
            onRetry={handleRetry}
          />
        ))}
      </section>
    );
  }

  return (
    <div className={styles.screen}>
      <DocumentBar
        document={document}
        onNewDocument={onNewDocument}
        onNewChat={handleNewChat}
        newChatDisabled={state.turns.length === 0}
      />

      {body}

      <p className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announce(last, restore)}
      </p>

      <div className={styles.dock}>
        <div className={styles.dockInner}>
          {away && state.turns.length > 0 && (
            <button type="button" className={styles.latest} onClick={toBottom}>
              <span aria-hidden="true">↓</span> Latest
            </button>
          )}
          <Composer
            inputRef={input}
            streaming={streaming}
            offline={!online}
            waiting={restore.status === 'loading'}
            mode={mode}
            onModeChange={setMode}
            onAsk={handleAsk}
            onStop={handleStop}
          />
        </div>
      </div>
    </div>
  );
}
