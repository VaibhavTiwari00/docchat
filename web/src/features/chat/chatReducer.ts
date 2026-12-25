import type {
  AskEvent,
  AskMode,
  DoneData,
  Source,
  StoredMessage,
  ToolEvent,
  ToolInput,
} from '../../api/types';

export type TurnStatus = 'streaming' | 'done' | 'stopped' | 'failed' | 'interrupted' | 'unanswered';

/** One tool call of the agent, as its "tool" events describe it. */
export interface ToolActivity {
  name: string;
  status: 'running' | 'finished';
  input?: ToolInput;
  /** How long the call took; sent when it finishes. */
  ms?: number;
  /** False when the tool failed and the agent got an error back instead of a result. */
  ok?: boolean;
}

/** One question and its answer. */
export interface Turn {
  id: string;
  question: string;
  /** How the question was answered: one search, or the agent with its tools. */
  mode: AskMode;
  /** The stand-alone question the API searched with, for a follow-up (Part 6). */
  rewrittenQuestion: string | null;
  answer: string;
  sources: Source[];
  tools: ToolActivity[];
  status: TurnStatus;
  error: { message: string; canRetry: boolean } | null;
  done: DoneData | null;
  /** Rebuilt from the saved conversation after a refresh, not answered in this visit. */
  restored: boolean;
}

export interface ChatState {
  /** Set by the first answer's meta event and sent with every later question. */
  conversationId: string | undefined;
  turns: Turn[];
}

export const initialChatState: ChatState = { conversationId: undefined, turns: [] };

export type ChatAction =
  | { type: 'ask'; turnId: string; question: string; mode?: AskMode }
  | { type: 'retry'; turnId: string; mode?: AskMode }
  | { type: 'tokens'; turnId: string; text: string }
  | { type: 'event'; turnId: string; event: Exclude<AskEvent, { type: 'token' }> }
  | { type: 'stopped'; turnId: string }
  | { type: 'interrupted'; turnId: string }
  | { type: 'failed'; turnId: string; message: string; canRetry: boolean }
  | { type: 'restored'; conversationId: string; messages: StoredMessage[] }
  | { type: 'reset' };

const newTurn = (id: string, question: string, mode: AskMode = 'simple'): Turn => ({
  id,
  question,
  mode,
  rewrittenQuestion: null,
  answer: '',
  sources: [],
  tools: [],
  status: 'streaming',
  error: null,
  done: null,
  restored: false,
});

/**
 * Turns saved messages back into turns: each question with the answer saved after it. A
 * question with no answer after it is one whose answer failed or was stopped; the backend
 * keeps only finished answers. An answer without a question before it cannot be shown.
 */
export function turnsFromMessages(messages: StoredMessage[]): Turn[] {
  const turns: Turn[] = [];
  messages.forEach((message, i) => {
    if (message.role !== 'user') return;
    const next = messages[i + 1];
    const reply = next?.role === 'assistant' ? next : undefined;
    turns.push({
      ...newTurn(`restored-${i}`, message.content),
      answer: reply?.content ?? '',
      sources: reply?.sources ?? [],
      status: reply ? 'done' : 'unanswered',
      restored: true,
    });
  });
  return turns;
}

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

/**
 * "started" adds a running call. "finished" closes the oldest running call of that tool:
 * the server reports calls in order, so two searches in a row stay two separate entries.
 */
function updateTools(tools: ToolActivity[], event: ToolEvent): ToolActivity[] {
  const { name, input, ms, ok } = event;
  if (event.status === 'started') {
    return [...tools, { name, status: 'running', ...(input && { input }) }];
  }
  const index = tools.findIndex((tool) => tool.name === name && tool.status === 'running');
  if (index === -1) return tools;
  return tools.map((tool, i) =>
    i === index
      ? {
          ...tool,
          status: 'finished' as const,
          ...(ms !== undefined && { ms }),
          ...(ok !== undefined && { ok }),
        }
      : tool,
  );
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
        tools: updateTools(turn.tools, event.data),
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
      return {
        ...state,
        turns: [...state.turns, newTurn(action.turnId, action.question, action.mode)],
      };
    case 'retry':
      return {
        ...state,
        turns: state.turns.map((turn) =>
          turn.id === action.turnId
            ? newTurn(turn.id, turn.question, action.mode ?? turn.mode)
            : turn,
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
    case 'restored':
      return { conversationId: action.conversationId, turns: turnsFromMessages(action.messages) };
    case 'reset':
      return initialChatState;
  }
}
