import { useCallback, useRef, useState } from 'react';
import type { DocumentInfo } from '../../api/types';
import { Button } from '../../components/Button/Button';
import { DeskLayout } from '../../components/DeskLayout/DeskLayout';
import { chat } from '../../copy';
import { useOnline } from '../../hooks/useOnline';
import { useStickToBottom } from '../../hooks/useStickToBottom';
import { parseMarkdown, toPlainText } from '../../lib/markdown';
import { isTouch } from '../../lib/pointer';
import { progressAnnouncement } from './activityText';
import { useAnswerMode } from './answerMode';
import styles from './ChatScreen.module.css';
import type { Turn } from './chatReducer';
import { Composer } from './Composer';
import { DocumentRail } from './DocumentRail';
import { SourcesPanel } from './SourcesPanel';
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
 */
function refocus(input: HTMLTextAreaElement | null) {
  if (!isTouch()) input?.focus();
}

/** Which answer's sources the panel shows, and which of its cards is selected. */
interface Selection {
  turnId: string;
  chunkId: string | null;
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

  // Nothing chosen means the latest answer that has sources, with no card selected.
  const [selection, setSelection] = useState<Selection | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const chosen = selection ? state.turns.find((turn) => turn.id === selection.turnId) : undefined;
  const shown = chosen ?? state.turns.findLast((turn) => turn.sources.length > 0);
  const selectedChunkId = chosen && selection ? selection.chunkId : null;
  const shownId = shown?.id;

  // Focusing a citation previews its source; clicking it (or Enter) also focuses the card.
  const handleCite = useCallback((turnId: string, chunkId: string, activate: boolean) => {
    setSelection({ turnId, chunkId });
    if (activate) setFocusRequest((n) => n + 1);
  }, []);

  const handleShowSources = useCallback((turnId: string) => {
    setSelection({ turnId, chunkId: null });
    setFocusRequest((n) => n + 1);
  }, []);

  const handleSelect = useCallback(
    (chunkId: string) => {
      if (shownId) setSelection({ turnId: shownId, chunkId });
    },
    [shownId],
  );

  const handleAsk = useCallback(
    (question: string) => {
      ask(question, mode);
      setSelection(null);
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
    setSelection(null);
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
          {chat.ready(document.filename)}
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
              <Button disabled={!online} onClick={() => handleAsk(suggestion)}>
                {suggestion}
              </Button>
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
            selectedChunkId={turn.id === chosen?.id ? selectedChunkId : null}
            onCite={handleCite}
            onShowSources={handleShowSources}
          />
        ))}
      </section>
    );
  }

  return (
    <DeskLayout
      rail={
        <DocumentRail
          document={document}
          onNewChat={handleNewChat}
          newChatDisabled={state.turns.length === 0}
          onChangeDocument={onNewDocument}
          mode={mode}
          onModeChange={setMode}
        />
      }
      aside={
        <SourcesPanel
          sources={shown?.sources ?? []}
          selectedChunkId={selectedChunkId}
          onSelect={handleSelect}
          focusRequest={focusRequest}
          question={shown?.question}
        />
      }
    >
      {body}

      <p className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announce(last, restore)}
      </p>

      <div className={styles.dock}>
        <div className={styles.dockInner}>
          {away && state.turns.length > 0 && (
            <button type="button" className={styles.latest} onClick={toBottom}>
              Latest
            </button>
          )}
          <Composer
            inputRef={input}
            streaming={streaming}
            offline={!online}
            waiting={restore.status === 'loading'}
            onAsk={handleAsk}
            onStop={handleStop}
          />
        </div>
      </div>
    </DeskLayout>
  );
}
