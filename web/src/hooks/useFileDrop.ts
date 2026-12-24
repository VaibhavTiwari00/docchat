import { useEffect, useEffectEvent, useState } from 'react';

/** True when a drag carries files, not text or links. */
const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;

/**
 * Makes the whole window a drop target for files while the calling component is mounted,
 * and reports whether files are being dragged over it. Dropping anywhere counts, so a near
 * miss never makes the browser open the file and leave the app. Drag events fire for every
 * element the pointer crosses, so a counter of entries minus exits tells when the drag has
 * really left. useEffectEvent lets the listeners call the latest onDrop without being
 * removed and added again on every render.
 */
export function useFileDrop(onDrop: (files: File[]) => void, enabled = true): boolean {
  const [dragging, setDragging] = useState(false);
  const drop = useEffectEvent((files: File[]) => {
    if (enabled) onDrop(files);
  });

  useEffect(() => {
    let depth = 0;
    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setDragging(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault(); // Without this the browser refuses the drop.
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onDropFiles = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      drop([...(event.dataTransfer?.files ?? [])]);
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDropFiles);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDropFiles);
    };
  }, []);

  return dragging && enabled;
}
