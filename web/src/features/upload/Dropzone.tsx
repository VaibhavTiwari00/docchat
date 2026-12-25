import { useRef, type ChangeEvent } from 'react';
import { Button } from '../../components/Button/Button';
import { upload } from '../../copy';
import { cx } from '../../lib/cx';
import { errorText } from '../../lib/errorCopy';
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
 * The upload area: a short drop box with the button and its hint in the centre. Dragging a
 * file anywhere onto the window turns its border to the action colour and washes the box,
 * and the button opens the file picker for keyboard and touch users. While a file uploads, that same button turns into Cancel: React keeps the
 * same element, so keyboard focus stays on it.
 */
export function Dropzone({ state, dragging, onFiles, onCancel, onRetry }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const uploading = state.status === 'uploading' ? state.file : undefined;
  const retryFile = state.status === 'error' && state.canRetry ? state.file : undefined;

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    onFiles([...(event.target.files ?? [])]);
    event.target.value = ''; // Choosing the same file again must still count as a change.
  };

  return (
    <div className={styles.dropzone}>
      <div className={cx(styles.page, dragging && styles.dragging)}>
        {uploading && (
          <>
            <p className={styles.fileName}>{uploading.name}</p>
            <p className={styles.meta}>{upload.uploading(formatSize(uploading.size))}</p>
          </>
        )}
        <Button
          variant={uploading ? 'secondary' : 'primary'}
          onClick={uploading ? onCancel : () => input.current?.click()}
        >
          {uploading ? upload.cancel : upload.choose}
        </Button>
        {!uploading && <p className={styles.hint}>{dragging ? upload.dropping : upload.drop}</p>}
        <input ref={input} type="file" accept={ACCEPTED_FILE_TYPES} hidden onChange={onChange} />
      </div>

      <p className="visually-hidden" role="status">
        {uploading ? upload.uploadingStatus(uploading.name) : ''}
      </p>
      {state.status === 'error' && (
        <div className={styles.error} role="alert">
          <p className={styles.errorText}>{errorText(state.message)}</p>
          {retryFile && <Button onClick={() => onRetry(retryFile)}>{upload.retry}</Button>}
        </div>
      )}
    </div>
  );
}
