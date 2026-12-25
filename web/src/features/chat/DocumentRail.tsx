import type { AskMode, DocumentInfo } from '../../api/types';
import { Brand } from '../../components/Brand/Brand';
import { Button } from '../../components/Button/Button';
import { RailDocument } from '../../components/Rail/RailDocument';
import { shell } from '../../copy';
import styles from './DocumentRail.module.css';
import { ModeMenu } from './ModeMenu';

interface Props {
  document: DocumentInfo;
  onNewChat: () => void;
  newChatDisabled: boolean;
  onChangeDocument: () => void;
  mode: AskMode;
  onModeChange: (mode: AskMode) => void;
}

/** The chat screen's rail (desktop) or top bar: brand, the document, actions and the mode. */
export function DocumentRail({
  document,
  onNewChat,
  newChatDisabled,
  onChangeDocument,
  mode,
  onModeChange,
}: Props) {
  return (
    <div className={styles.rail}>
      <Brand />
      <RailDocument name={document.filename} pages={document.page_count} status="ready" />
      <div className={styles.actions} role="group" aria-label={shell.actions}>
        <Button variant="secondary" onClick={onNewChat} disabled={newChatDisabled}>
          {shell.newChat}
        </Button>
        <Button variant="quiet" onClick={onChangeDocument}>
          {shell.changeDocument}
        </Button>
      </div>
      <div className={styles.mode}>
        <ModeMenu mode={mode} onChange={onModeChange} />
      </div>
    </div>
  );
}
