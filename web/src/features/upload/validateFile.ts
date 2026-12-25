/** For the file picker: only offer PDF and plain text files. */
export const ACCEPTED_FILE_TYPES = '.pdf,.txt,application/pdf,text/plain';

/**
 * Checks a file before it is uploaded, so obvious mistakes get an answer at once instead
 * of after a wait. The API checks again by reading the file's content, so this is for
 * speed and clear messages, not for security. Returns a message, or null when it is fine.
 */
export function validateFile(file: File, maxBytes: number): string | null {
  const name = file.name.toLowerCase();
  const isPdf = name.endsWith('.pdf') || file.type === 'application/pdf';
  const isText = name.endsWith('.txt') || file.type === 'text/plain';
  if (!isPdf && !isText) return `“${file.name}” is not a PDF or .txt file.`;
  if (file.size === 0) return `“${file.name}” is empty.`;
  if (file.size > maxBytes) return `“${file.name}” is larger than ${formatSize(maxBytes)}.`;
  return null;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`;
}
