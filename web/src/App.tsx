import { useCallback, useEffect, useRef, useState } from 'react';
import styles from './App.module.css';
import type { DocumentInfo, UploadedDocument } from './api/types';
import { AppHeader } from './components/AppHeader/AppHeader';
import { OfflineBanner } from './components/OfflineBanner/OfflineBanner';
import { ChatScreen } from './features/chat/ChatScreen';
import { forgetConversation } from './features/chat/savedConversation';
import { ProcessingScreen } from './features/upload/ProcessingScreen';
import {
  loadSavedDocument,
  saveDocument,
  type SavedDocument,
} from './features/upload/savedDocument';
import { UploadScreen } from './features/upload/UploadScreen';
import { isTouch } from './lib/pointer';

/** Which screen is showing, with what that screen needs. */
type Stage =
  | { name: 'upload'; retryFile?: File; notice?: string }
  | { name: 'processing'; document: SavedDocument; file?: File; restoring: boolean }
  | { name: 'ready'; document: DocumentInfo };

/** After a reload, carry on with the document this tab had open. */
function initialStage(): Stage {
  const saved = loadSavedDocument();
  return saved ? { name: 'processing', document: saved, restoring: true } : { name: 'upload' };
}

export function App() {
  const [stage, setStage] = useState<Stage>(initialStage);
  const [navigated, setNavigated] = useState(false);
  const main = useRef<HTMLElement>(null);

  const go = useCallback((next: Stage) => {
    setStage(next);
    setNavigated(true);
  }, []);

  /*
   * A new screen replaces the old one without a page load, so the browser would leave
   * keyboard focus on an element that no longer exists. After every screen change, focus
   * moves to the new screen's heading (or the element marked data-autofocus), so keyboard
   * and screen reader users continue from the top of the new screen. On touch screens the
   * heading gets it instead, because focusing the question box would open the keyboard.
   */
  useEffect(() => {
    if (!navigated) return;
    window.scrollTo(0, 0);
    const target =
      (isTouch() ? null : main.current?.querySelector<HTMLElement>('[data-autofocus]')) ??
      main.current?.querySelector<HTMLElement>('h1');
    target?.focus();
  }, [stage, navigated]);

  const handleUploaded = useCallback(
    (document: UploadedDocument, file: File) => {
      saveDocument(document);
      go({ name: 'processing', document, file, restoring: false });
    },
    [go],
  );

  const handleReady = useCallback(
    (document: DocumentInfo) => go({ name: 'ready', document }),
    [go],
  );

  // Another document means a fresh start: forget the old one and its conversation.
  const startOver = useCallback(
    (retryFile?: File, notice?: string) => {
      saveDocument(undefined);
      forgetConversation();
      go({ name: 'upload', retryFile, notice });
    },
    [go],
  );

  const documentGone = useCallback((message: string) => startOver(undefined, message), [startOver]);

  return (
    <div className={styles.app}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <AppHeader />
      <OfflineBanner />
      <main id="main" ref={main} className={styles.main} tabIndex={-1}>
        {stage.name === 'upload' && (
          <UploadScreen
            onUploaded={handleUploaded}
            retryFile={stage.retryFile}
            notice={stage.notice}
          />
        )}
        {stage.name === 'processing' && (
          <ProcessingScreen
            key={stage.document.id}
            document={stage.document}
            restoring={stage.restoring}
            onReady={handleReady}
            onRetry={stage.file && (() => startOver(stage.file))}
            onStartOver={() => startOver()}
          />
        )}
        {stage.name === 'ready' && (
          <ChatScreen
            document={stage.document}
            onNewDocument={() => startOver()}
            onDocumentGone={documentGone}
          />
        )}
      </main>
    </div>
  );
}
