/*
 * Every word the interface shows lives in this file, so the voice stays the same on every
 * screen: plain words, sentence case, and one word for one action everywhere ("Ask" is
 * always "Ask", never "Send" in one place and "Submit" in another). Components import
 * these strings instead of writing their own. Error messages say what happened and what
 * to do next, without apologising. Each area of the app has its own object below; when a
 * component needs a new string, add it to that area's object.
 */

/** The rail (desktop) or top bar (tablet, mobile): brand, document and chat actions. */
export const shell = {
  wordmark: 'DocChat',
  skipLink: 'Skip to content',
  newChat: 'New chat',
  changeDocument: 'Change document',
};

/** The upload screen. */
export const upload = {
  heading: 'Add a document',
  helper: 'PDF or text file, up to 10 MB.',
};

/** The processing screen, while the document is being read. */
export const processing = {
  status: 'Reading your document. This takes a few seconds.',
};

/** The conversation: empty state, questions, answers and their status lines. */
export const chat = {
  ready: (fileName: string) => `Ready. Ask a question about ${fileName}.`,
};

/** The question box. */
export const composer = {
  placeholder: 'Ask about this document',
  ask: 'Ask',
  stop: 'Stop',
};

/** The sources panel, drawer and sheet. */
export const sources = {
  heading: 'Sources',
  toggle: (count: number) => `Sources (${count})`,
};

/** The "How this was answered" disclosure under each answer. */
export const disclosure = {
  summary: 'How this was answered',
};

/** Error messages: what happened, then what to do. */
export const errors = {
  tooLarge: 'That file is larger than 10 MB. Choose a smaller file.',
  unsupportedType: 'Only PDF and text files are supported.',
  stillReading: 'The document is still being read. Try again in a moment.',
  tooManyRequests: 'Too many requests. Wait a minute, then try again.',
  aiUnavailable: 'The AI service did not respond. Try again.',
  interrupted: 'The answer stopped early. The text above is partial. Retry to get the full answer.',
};
