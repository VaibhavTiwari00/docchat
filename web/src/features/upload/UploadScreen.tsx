import { useCallback } from 'react';
import type { UploadedDocument } from '../../api/types';
import { upload as copy } from '../../copy';
import { useFileDrop } from '../../hooks/useFileDrop';
import { Dropzone } from './Dropzone';
import styles from './UploadScreen.module.css';
import { useUpload } from './useUpload';

interface Props {
  onUploaded: (document: UploadedDocument, file: File) => void;
  /** Uploads this file straight away: a retry after processing failed. */
  retryFile?: File;
  /** Why the app came back here, e.g. the document open before was deleted. */
  notice?: string;
}

/** "Add a document": a heading, a portrait drop target and its limits beside it. */
export function UploadScreen({ onUploaded, retryFile, notice }: Props) {
  const { state, upload, cancel, reject } = useUpload({
    initialFile: retryFile,
    initialError: notice,
    onUploaded,
  });

  const handleFiles = useCallback(
    (files: File[]) => {
      const [first] = files;
      if (!first) return;
      if (files.length > 1) reject(copy.oneFile);
      else upload(first);
    },
    [reject, upload],
  );
  const dragging = useFileDrop(handleFiles, state.status !== 'uploading');

  return (
    <section className={styles.screen} aria-labelledby="upload-title">
      <h1 id="upload-title" className={styles.title} tabIndex={-1}>
        {copy.heading}
      </h1>
      <p className={styles.helper}>{copy.helper}</p>
      <div className={styles.layout}>
        <Dropzone
          state={state}
          dragging={dragging}
          onFiles={handleFiles}
          onCancel={cancel}
          onRetry={upload}
        />
        <div className={styles.notes}>
          <ul className={styles.limits} aria-label={copy.limitsLabel}>
            {copy.limits.map((limit) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
          <p className={styles.note}>{copy.demoNote}</p>
        </div>
      </div>
    </section>
  );
}
