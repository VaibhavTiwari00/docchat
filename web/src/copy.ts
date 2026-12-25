/*
 * Every word the interface shows lives in this file, so the voice stays the same on every
 * screen: plain words, sentence case, and one word for one action everywhere ("Ask" is
 * always "Ask", never "Send" in one place and "Submit" in another). Components import
 * these strings instead of writing their own. Error messages say what happened and what
 * to do next, without apologising. Each area of the app has its own object below; when a
 * component needs a new string, add it to that area's object.
 */

import { env } from './lib/env';

/** The rail (desktop) or top bar (tablet, mobile): brand, document and chat actions. */
export const shell = {
  wordmark: 'DocChat',
  skipLink: 'Skip to content',
  newChat: 'New chat',
  changeDocument: 'Change document',
  /** The rail's label for the document block and the chat actions. */
  document: 'Document',
  actions: 'Chat actions',
  pages: (count: number) => (count === 1 ? '1 page' : `${count} pages`),
  statusReading: 'Reading',
  statusReady: 'Ready',
};

/** The upload screen. */
export const upload = {
  heading: 'Add a document',
  helper: `PDF or text file, up to ${env.maxUploadMb} MB.`,
  choose: 'Choose a file',
  drop: 'or drop it here',
  dropping: 'Drop it anywhere to upload',
  uploading: (size: string) => `Uploading ${size}`,
  uploadingStatus: (fileName: string) => `Uploading ${fileName}`,
  cancel: 'Cancel upload',
  retry: 'Try again',
  oneFile: 'Drop one file at a time.',
  emptyFile: (fileName: string) => `“${fileName}” is empty.`,
  demoNote:
    'This is a public demo. Your file is sent to third-party AI services to index and answer it, so don’t upload anything private or confidential.',
};

/** The processing screen, while the document is being read. */
export const processing = {
  status: 'Reading your document. This takes a few seconds.',
  restoring: 'Opening your document.',
  slow: 'Still reading. Long documents can take up to a minute.',
  retrying: 'Lost the connection to DocChat. Trying again.',
  elapsed: (seconds: number) => `${seconds} s`,
  failed: 'This document couldn’t be read.',
  retry: 'Try again',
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
  close: 'Close sources',
  empty: 'The pages an answer cites appear here.',
  forQuestion: (question: string) => `For: ${question}`,
  card: (n: number, page: number) => `Source ${n}, page ${page}`,
  show: (n: number, page: number) => `Show source ${n}, page ${page}`,
  page: (page: number) => `Page ${page}`,
  match: (score: number) => `Match ${score.toFixed(2)}`,
};

/**
 * The "How this was answered" disclosure under each answer, and the live status phrases
 * shown and announced while an answer is on its way. Status phrases are plain statements:
 * no trailing ellipsis.
 */
export const disclosure = {
  summary: 'How this was answered',
  // Live status, present tense.
  answering: 'Answering',
  writing: 'Writing the answer',
  searchingFor: (query: string) => `Searching for “${query}”`,
  searchingDocument: 'Searching the document',
  readingPage: (page: number) => `Reading page ${page}`,
  readingAPage: 'Reading a page',
  calculating: 'Calculating',
  using: (name: string) => `Using ${name}`,
  // Finished steps, past tense.
  searchedFor: (query: string) => `Searched for “${query}”`,
  searchedDocument: 'Searched the document',
  readPage: (page: number) => `Read page ${page}`,
  readAPage: 'Read a page',
  calculated: (expression: string) => `Calculated ${expression}`,
  calculatedPlain: 'Calculated',
  used: (name: string) => `Used ${name}`,
  aTool: 'a tool',
  failed: 'failed',
  liveSteps: 'Agent steps',
  noTool: 'Answered without using a tool.',
  oneSearch: (count: string, passages: number) =>
    passages === 0
      ? 'One search, no passages found'
      : `One search, ${count} ${passages === 1 ? 'passage' : 'passages'}`,
  // Meta under the steps.
  steps: 'Steps',
  time: 'Time',
  tokens: 'Tokens',
  tokenUsage: (input: string, output: string) => `${input} in, ${output} out`,
};

/** Error messages: what happened, then what to do. */
export const errors = {
  tooLarge: `That file is larger than ${env.maxUploadMb} MB. Choose a smaller file.`,
  unsupportedType: 'Only PDF and text files are supported.',
  stillReading: 'The document is still being read. Try again in a moment.',
  tooManyRequests: 'Too many requests. Wait a minute, then try again.',
  aiUnavailable: 'The AI service did not respond. Try again.',
  interrupted: 'The answer stopped early. The text above is partial. Retry to get the full answer.',
};
