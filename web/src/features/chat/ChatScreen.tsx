import type { DocumentInfo } from '../../api/types';
import styles from './ChatScreen.module.css';
import { DocumentBar } from './DocumentBar';

interface Props {
  document: DocumentInfo;
  onNewDocument: () => void;
}

export function ChatScreen({ document, onNewDocument }: Props) {
  return (
    <div className={styles.screen}>
      <DocumentBar document={document} onNewDocument={onNewDocument} />
      <section className={styles.empty} aria-labelledby="chat-title">
        <h1 id="chat-title" className={styles.title} tabIndex={-1}>
          What do you want to know?
        </h1>
        <p className={styles.lede}>
          Answers come only from this document, and every claim points to its page.
        </p>
      </section>
    </div>
  );
}
