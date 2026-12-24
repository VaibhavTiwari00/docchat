import type { AskEvent, DoneData, Source } from '../../api/types';

export type TurnStatus = 'streaming' | 'done' | 'stopped' | 'failed' | 'interrupted';

export interface ToolActivity {
  name: string;
  status: 'running' | 'finished';
}

/** One question and its answer. */
export interface Turn {
  id: string;
  question: string;
  /** The stand-alone question the API searched with, for a follow-up (Part 6). */
  rewrittenQuestion: string | null;
  answer: string;
  sources: Source[];
  tools: ToolActivity[];
  status: TurnStatus;
  error: { message: string; canRetry: boolean } | null;
  done: DoneData | null;
}

export interface ChatState {
  /** Set by the first answer's meta event and sent with every later question. */
  conversationId: string | undefined;
  turns: Turn[];
}

export const initialChatState: ChatState = { conversationId: undefined, turns: [] };

export type ChatAction =
  | { type: 'ask'; turnId: string; question: string }
  | { type: 'retry'; turnId: string }
  | { type: 'tokens'; turnId: string; text: string }
  | { type: 'event'; turnId: string; event: Exclude<AskEvent, { type: 'token' }> }
  | { type: 'stopped'; turnId: string }
  | { type: 'interrupted'; turnId: string }
  | { type: 'failed'; turnId: string; message: string; canRetry: boolean }
  | { type: 'reset' };

const newTurn = (id: string, question: string): Turn => ({
  id,
  question,
  rewrittenQuestion: null,
  answer: '',
  sources: [],
  tools: [],
  status: 'streaming',
  error: null,
  done: null,
});

/** Changes one turn, but only while it is streaming: anything arriving later is ignored. */
function updateStreaming(
  state: ChatState,
  turnId: string,
  change: (turn: Turn) => Turn,
): ChatState {
  let changed = false;
  const turns = state.turns.map((turn) => {
    if (turn.id !== turnId || turn.status !== 'streaming') return turn;
    changed = true;
    return change(turn);
  });
  return changed ? { ...state, turns } : state;
}

/** Adds sources not seen yet; an agent can send several "sources" events. */
function mergeSources(known: Source[], incoming: Source[]): Source[] {
  const ids = new Set(known.map((source) => source.chunkId));
  return [...known, ...incoming.filter((source) => !ids.has(source.chunkId))];
}

function updateTools(tools: ToolActivity[], name: string, status: 'started' | 'finished') {
  if (status === 'started') return [...tools, { name, status: 'running' as const }];
  const index = tools.findLastIndex((tool) => tool.name === name && tool.status === 'running');
  return tools.map((tool, i) => (i === index ? { ...tool, status: 'finished' as const } : tool));
}

function applyEvent(state: ChatState, turnId: string, event: Exclude<AskEvent, { type: 'token' }>) {
  switch (event.type) {
    case 'meta': {
      const next = updateStreaming(state, turnId, (turn) => ({
        ...turn,
        rewrittenQuestion: event.data.rewrittenQuestion ?? null,
      }));
      return next === state ? state : { ...next, conversationId: event.data.conversationId };
    }
    case 'sources':
      return updateStreaming(state, turnId, (turn) => ({
        ...turn,
        sources: mergeSources(turn.sources, event.data),
      }));
    case 'tool':
      return updateStreaming(state, turnId, (turn) => ({
        ...turn,
        tools: updateTools(turn.tools, event.data.name, event.data.status),
      }));
    case 'done':
      return updateStreaming(state, turnId, (turn) => ({
        ...turn,
        status: 'done',
        // The final text is the server's own copy, in case a token went missing.
        answer: event.data.answer || turn.answer,
        done: event.data,
      }));
    case 'error':
      return updateStreaming(state, turnId, (turn) => ({
        ...turn,
        status: 'failed',
        error: { message: 'The answer couldn’t be completed.', canRetry: true },
      }));
  }
}

/**
 * All chat state changes in one pure function: (state, action) → new state. It never
 * changes the old state, so React can tell what changed by comparing references, and
 * unchanged turns keep their identity, which lets memoized turns skip re-rendering.
 */
export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'ask':
      return { ...state, turns: [...state.turns, newTurn(action.turnId, action.question)] };
    case 'retry':
      return {
        ...state,
        turns: state.turns.map((turn) =>
          turn.id === action.turnId ? newTurn(turn.id, turn.question) : turn,
        ),
      };
    case 'tokens':
      return updateStreaming(state, action.turnId, (turn) => ({
        ...turn,
        answer: turn.answer + action.text,
      }));
    case 'event':
      return applyEvent(state, action.turnId, action.event);
    case 'stopped':
      return updateStreaming(state, action.turnId, (turn) => ({ ...turn, status: 'stopped' }));
    case 'interrupted':
      return updateStreaming(state, action.turnId, (turn) => ({
        ...turn,
        status: 'interrupted',
        error: { message: 'The connection dropped before the answer finished.', canRetry: true },
      }));
    case 'failed':
      return updateStreaming(state, action.turnId, (turn) => ({
        ...turn,
        status: 'failed',
        error: { message: action.message, canRetry: action.canRetry },
      }));
    case 'reset':
      return initialChatState;
  }
}
