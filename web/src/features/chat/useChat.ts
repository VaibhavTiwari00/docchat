import { useCallback, useEffect, useEffectEvent, useReducer, useRef, useState } from 'react';
import { useApi } from '../../api/apiContext';
import { ApiError, describeError } from '../../api/errors';
import type { AskMode } from '../../api/types';
import { chatReducer, initialChatState } from './chatReducer';
import { loadSavedConversation, saveConversation } from './savedConversation';
import { createTokenBatcher } from './tokenBatcher';

let turnCount = 0;
const newTurnId = () => `turn-${++turnCount}`;

/** Bringing back the conversation this tab had open before a refresh. */
export type RestoreState =
  | { status: 'none' }
  | { status: 'loading'; conversationId: string }
  | { status: 'failed'; conversationId: string; message: string }
  /** The server no longer has it: the chat starts empty, with a notice. */
  | { status: 'gone' };

interface Options {
  /** The document itself has gone; called with the message to show on the upload screen. */
  onDocumentGone?: (message: string) => void;
}

/**
 * Runs the conversation: sends questions, reads each answer stream into the reducer and
 * handles Stop, Retry and New chat. Only one answer streams at a time. Its AbortController
 * is aborted by Stop, by New chat and when the screen unmounts, which ends the request and
 * tells the server to stop generating. The conversation id is kept in sessionStorage, so
 * after a refresh the saved messages are loaded again and follow-ups keep their context.
 */
export function useChat(documentId: string, { onDocumentGone }: Options = {}) {
  const api = useApi();
  const [saved] = useState(() => loadSavedConversation(documentId));
  const [state, dispatch] = useReducer(chatReducer, saved, (conversationId) => ({
    ...initialChatState,
    conversationId,
  }));
  const [restore, setRestore] = useState<RestoreState>(() =>
    saved ? { status: 'loading', conversationId: saved } : { status: 'none' },
  );
  const active = useRef<{ turnId: string; controller: AbortController } | null>(null);

  // An effect event reads the latest callback without making the effect below re-run.
  const documentGone = useEffectEvent((message: string) => onDocumentGone?.(message));

  useEffect(() => {
    if (restore.status !== 'loading') return;
    const { conversationId } = restore;
    const controller = new AbortController();
    api.getConversation(documentId, conversationId, controller.signal).then(
      (conversation) => {
        dispatch({
          type: 'restored',
          conversationId: conversation.conversationId,
          messages: conversation.messages,
        });
        setRestore({ status: 'none' });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const code = error instanceof ApiError ? error.code : undefined;
        if (code === 'CONVERSATION_NOT_FOUND') {
          dispatch({ type: 'reset' });
          setRestore({ status: 'gone' });
        } else if (code === 'DOCUMENT_NOT_FOUND') {
          documentGone(describeError(error).message);
        } else {
          setRestore({ status: 'failed', conversationId, message: describeError(error).message });
        }
      },
    );
    return () => controller.abort();
  }, [api, documentId, restore]);

  // Remember the conversation for a refresh; New chat (no id) forgets it.
  useEffect(() => {
    saveConversation(documentId, state.conversationId);
  }, [documentId, state.conversationId]);

  const run = useCallback(
    async (turnId: string, question: string, mode: AskMode, conversationId: string | undefined) => {
      const previous = active.current;
      if (previous) {
        previous.controller.abort();
        dispatch({ type: 'stopped', turnId: previous.turnId });
      }
      const controller = new AbortController();
      active.current = { turnId, controller };
      const tokens = createTokenBatcher((text) => dispatch({ type: 'tokens', turnId, text }));
      let started = false;
      let finished = false;

      try {
        const body = { question, conversationId, mode };
        const events = api.ask(documentId, body, controller.signal);
        for await (const event of events) {
          started = true;
          if (event.type === 'token') {
            tokens.add(event.data.text);
            continue;
          }
          tokens.flush();
          dispatch({ type: 'event', turnId, event });
          if (event.type === 'done' || event.type === 'error') finished = true;
        }
        tokens.flush();
        // The stream closed without "done" or "error": the answer is incomplete.
        if (!finished) dispatch({ type: 'interrupted', turnId });
      } catch (error) {
        if (controller.signal.aborted) return; // Stop, New chat or unmount: already handled.
        tokens.flush();
        if (started) dispatch({ type: 'interrupted', turnId });
        else dispatch({ type: 'failed', turnId, ...describeError(error) });
      } finally {
        tokens.cancel();
        if (active.current?.controller === controller) active.current = null;
      }
    },
    [api, documentId],
  );

  /** Asking puts away a restore notice or problem: the chat carries on from here. */
  const clearRestore = useCallback(
    () => setRestore((current) => (current.status === 'none' ? current : { status: 'none' })),
    [],
  );

  const ask = useCallback(
    (question: string, mode: AskMode) => {
      const turnId = newTurnId();
      dispatch({ type: 'ask', turnId, question, mode });
      clearRestore();
      void run(turnId, question, mode, state.conversationId);
    },
    [run, clearRestore, state.conversationId],
  );

  const retry = useCallback(
    (turnId: string, question: string, mode: AskMode) => {
      dispatch({ type: 'retry', turnId, mode });
      void run(turnId, question, mode, state.conversationId);
    },
    [run, state.conversationId],
  );

  const stop = useCallback(() => {
    const current = active.current;
    if (!current) return;
    active.current = null;
    current.controller.abort();
    dispatch({ type: 'stopped', turnId: current.turnId });
  }, []);

  const newChat = useCallback(() => {
    active.current?.controller.abort();
    active.current = null;
    dispatch({ type: 'reset' });
    clearRestore();
  }, [clearRestore]);

  const retryRestore = useCallback(
    () =>
      setRestore((current) =>
        current.status === 'failed'
          ? { status: 'loading', conversationId: current.conversationId }
          : current,
      ),
    [],
  );

  useEffect(() => () => active.current?.controller.abort(), []);

  return { state, restore, ask, retry, stop, newChat, retryRestore, dismissNotice: clearRestore };
}
