import { useCallback, useEffect, useReducer, useRef } from 'react';
import { useApi } from '../../api/apiContext';
import { describeError } from '../../api/errors';
import { chatReducer, initialChatState } from './chatReducer';
import { createTokenBatcher } from './tokenBatcher';

let turnCount = 0;
const newTurnId = () => `turn-${++turnCount}`;

/**
 * Runs the conversation: sends questions, reads each answer stream into the reducer and
 * handles Stop, Retry and New chat. Only one answer streams at a time. Its AbortController
 * is aborted by Stop, by New chat and when the screen unmounts, which ends the request and
 * tells the server to stop generating.
 */
export function useChat(documentId: string) {
  const api = useApi();
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const active = useRef<{ turnId: string; controller: AbortController } | null>(null);

  const run = useCallback(
    async (turnId: string, question: string, conversationId: string | undefined) => {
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
        const events = api.ask(documentId, { question, conversationId }, controller.signal);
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

  const ask = useCallback(
    (question: string) => {
      const turnId = newTurnId();
      dispatch({ type: 'ask', turnId, question });
      void run(turnId, question, state.conversationId);
    },
    [run, state.conversationId],
  );

  const retry = useCallback(
    (turnId: string, question: string) => {
      dispatch({ type: 'retry', turnId });
      void run(turnId, question, state.conversationId);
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
  }, []);

  useEffect(() => () => active.current?.controller.abort(), []);

  return { state, ask, retry, stop, newChat };
}
