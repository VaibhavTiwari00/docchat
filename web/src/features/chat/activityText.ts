import type { DoneData, ToolInput } from '../../api/types';
import { disclosure as copy } from '../../copy';
import type { ToolActivity, Turn } from './chatReducer';

/** Tool inputs are written by the model and can run long: lines show about this much. */
const MAX_INPUT = 60;

const numbers = new Intl.NumberFormat('en');

/** Shortens text to at most `max` characters on one line, ending in "…" when cut. */
export function clip(text: string, max = MAX_INPUT): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** "88 ms" under a second, "2.4 s" from there on. */
export function formatDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** A count with thousands separators: 1,234. */
export const formatCount = (n: number) => numbers.format(n);

function textInput(input: ToolInput | undefined, key: string): string | undefined {
  const value = input?.[key];
  return typeof value === 'string' && value.trim() !== '' ? clip(value) : undefined;
}

function pageInput(input: ToolInput | undefined): number | undefined {
  const value = input?.page;
  const page = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof page === 'number' && Number.isInteger(page) && page > 0 ? page : undefined;
}

/**
 * Words for one tool call: present tense while it runs ("Reading page 7"), past tense once
 * it has finished ("Read page 7"). The words live in copy.disclosure. The names are the API's own tools. Inputs the server did
 * not send fall back to plain words, and a tool this app does not know still gets a line.
 * The result is shown as text, never as markup, because the model wrote the input.
 */
export function toolLabel(tool: Pick<ToolActivity, 'name' | 'input'>, finished: boolean): string {
  switch (tool.name) {
    case 'search_document': {
      const query = textInput(tool.input, 'query');
      if (finished) return query ? copy.searchedFor(query) : copy.searchedDocument;
      return query ? copy.searchingFor(query) : copy.searchingDocument;
    }
    case 'get_page': {
      const page = pageInput(tool.input);
      if (finished) return page ? copy.readPage(page) : copy.readAPage;
      return page ? copy.readingPage(page) : copy.readingAPage;
    }
    case 'calculate': {
      const expression = textInput(tool.input, 'expression');
      if (finished) return expression ? copy.calculated(expression) : copy.calculatedPlain;
      return copy.calculating;
    }
    default: {
      const name = clip(tool.name, 40) || copy.aTool;
      return finished ? copy.used(name) : copy.using(name);
    }
  }
}

/** One line of "How this was answered". */
export interface Step {
  label: string;
  ms?: number;
  ok?: boolean;
}

/**
 * The tool calls behind a finished answer. done.toolCalls is the server's own list with the
 * exact durations; the live "tool" events add what each call was given, matched in order.
 * Without toolCalls (a server before Part 6) the live entries stand on their own.
 */
export function answerSteps(tools: ToolActivity[], done: DoneData): Step[] {
  if (!done.toolCalls) {
    return tools.map((tool) => ({ label: toolLabel(tool, true), ms: tool.ms, ok: tool.ok }));
  }
  return done.toolCalls.map((call, i) => {
    const live = tools[i]?.name === call.name ? tools[i] : undefined;
    return {
      label: toolLabel({ name: call.name, input: live?.input }, true),
      ms: call.ms,
      ok: live?.ok,
    };
  });
}

/** The stand-alone question a follow-up was searched with, when it says something new. */
export function searchedFor(turn: Pick<Turn, 'question' | 'rewrittenQuestion'>): string | null {
  const rewritten = turn.rewrittenQuestion?.trim();
  if (!rewritten) return null;
  return rewritten.toLowerCase() === turn.question.trim().toLowerCase() ? null : rewritten;
}

/**
 * What the screen reader hears while an answer is on its way: the step running now. Between
 * two steps it keeps the last one rather than flicking back and forth, and once the text
 * starts it says so once.
 */
export function progressAnnouncement(turn: Turn): string {
  const latest = turn.tools.at(-1);
  if (!latest) return copy.answering;
  const running = turn.tools.findLast((tool) => tool.status === 'running');
  if (running) return toolLabel(running, false);
  return turn.answer ? copy.writing : toolLabel(latest, false);
}
