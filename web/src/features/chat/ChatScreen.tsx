import { useCallback, useRef } from 'react';
import type { DocumentInfo } from '../../api/types';
import { useOnline } from '../../hooks/useOnline';
import { useStickToBottom } from '../../hooks/useStickToBottom';
import { parseMarkdown, toPlainText } from '../../lib/markdown';
import styles from './ChatScreen.module.css';
import type { Turn } from './chatReducer';
import { Composer } from './Composer';
import { DocumentBar } from './DocumentBar';
import { TurnView } from './Turn';
import { useChat } from './useChat';

const SUGGESTIONS = [
  'Summarize this document in five points',
  'What are the key dates and deadlines?',
  'Who is this document written for?',
];

/** What the screen reader live region says about the latest answer. */
function announce(turn: Turn | undefined): string {
  if (!turn) return '';
  switch (turn.status) {
    case 'streaming':
      return 'Answering…';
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
}

export function ChatScreen({ document, onNewDocument }: Props) {
  const { state, ask, retry, stop, newChat } = useChat(document.id);
  const online = useOnline();
  const input = useRef<HTMLTextAreaElement>(null);
  const { away, toBottom } = useStickToBottom(state.turns);
  const last = state.turns.at(-1);
  const streaming = last?.status === 'streaming';

  const handleAsk = useCallback(
    (question: string) => {
      ask(question);
      toBottom();
      refocus(input.current);
    },
    [ask, toBottom],
  );

  // Stop, Retry and New chat remove or disable the button just pressed, which would drop
  // keyboard focus on the page itself; it moves back to the question box instead.
  const handleStop = useCallback(() => {
    stop();
    refocus(input.current);
  }, [stop]);

  const handleRetry = useCallback(
    (turnId: string, question: string) => {
      retry(turnId, question);
      refocus(input.current);
    },
    [retry],
  );

  const handleNewChat = useCallback(() => {
    newChat();
    refocus(input.current);
  }, [newChat]);

  return (
    <div className={styles.screen}>
      <DocumentBar
        document={document}
        onNewDocument={onNewDocument}
        onNewChat={handleNewChat}
        newChatDisabled={state.turns.length === 0}
      />

      {state.turns.length === 0 ? (
        <section className={styles.empty} aria-labelledby="chat-title">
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
      ) : (
        <section className={styles.conversation} aria-labelledby="chat-title">
          <h1 id="chat-title" className="visually-hidden" tabIndex={-1}>
            Questions and answers about {document.filename}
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
      )}

      <p className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announce(last)}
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
            onAsk={handleAsk}
            onStop={handleStop}
          />
        </div>
      </div>
    </div>
  );
}
