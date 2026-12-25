import { useRef, type ChangeEvent } from 'react';
import { Button } from '../../components/Button/Button';
import { cx } from '../../lib/cx';
import { env } from '../../lib/env';
import styles from './Dropzone.module.css';
import type { UploadState } from './useUpload';
import { ACCEPTED_FILE_TYPES, formatSize } from './validateFile';

interface Props {
  state: UploadState;
  dragging: boolean;
  onFiles: (files: File[]) => void;
  onCancel: () => void;
  onRetry: (file: File) => void;
}

/**
 * The upload area. Dragging a file anywhere onto the page lights it up, and the button
 * opens the file picker for keyboard and touch users. While a file uploads, that same
 * button turns into Cancel: React keeps the same element, so keyboard focus stays on it.
 */
export function Dropzone({ state, dragging, onFiles, onCancel, onRetry }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const uploading = state.status === 'uploading' ? state.file : undefined;
  const retryFile = state.status === 'error' && state.canRetry ? state.file : undefined;

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    onFiles([...(event.target.files ?? [])]);
    event.target.value = ''; // Choosing the same file again must still count as a change.
  };

  let prompt = 'Drop a PDF or text file here';
  if (uploading) prompt = uploading.name;
  else if (dragging) prompt = 'Drop it anywhere to upload';

  return (
    <div>
      <div className={cx(styles.zone, dragging && styles.dragging, uploading && styles.uploading)}>
        <p className={styles.prompt}>{prompt}</p>
        <p className={styles.meta}>
          {uploading
            ? `Uploading · ${formatSize(uploading.size)}`
            : `PDF or TXT · up to ${env.maxUploadMb} MB`}
        </p>
        {uploading && (
          <div className={styles.track} aria-hidden="true">
            <span className={styles.bar} />
          </div>
        )}
        <Button
          variant={uploading ? 'secondary' : 'primary'}
          className={styles.action}
          onClick={uploading ? onCancel : () => input.current?.click()}
        >
          {uploading ? 'Cancel upload' : 'Choose a file'}
        </Button>
        <input ref={input} type="file" accept={ACCEPTED_FILE_TYPES} hidden onChange={onChange} />
      </div>

      <p className="visually-hidden" role="status">
        {uploading ? `Uploading ${uploading.name}` : ''}
      </p>
      {state.status === 'error' && (
        <div className={styles.error} role="alert">
          <p>{state.message}</p>
          {retryFile && <Button onClick={() => onRetry(retryFile)}>Try again</Button>}
        </div>
      )}
    </div>
  );
}
