import type { DocumentInfo } from '../../api/types';
import { Button } from '../../components/Button/Button';
import styles from './DocumentBar.module.css';

interface Props {
  document: DocumentInfo;
  onNewDocument: () => void;
  onNewChat: () => void;
  /** Nothing to clear yet: the conversation is empty. */
  newChatDisabled: boolean;
}

/** Which document the chat is about, a fresh start, and the way to another document. */
export function DocumentBar({ document, onNewDocument, onNewChat, newChatDisabled }: Props) {
  const pages = document.page_count;
  return (
    <div className={styles.bar}>
      <p className={styles.info}>
        <span className={styles.label}>Document</span>
        <span className={styles.name} title={document.filename}>
          {document.filename}
        </span>
        {pages !== null && (
          <span className={styles.meta}>
            {pages} {pages === 1 ? 'page' : 'pages'}
          </span>
        )}
      </p>
      <div className={styles.actions}>
        <Button onClick={onNewChat} disabled={newChatDisabled}>
          New chat
        </Button>
        <Button onClick={onNewDocument}>New document</Button>
      </div>
    </div>
  );
}
