import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { answerQuestion, type AskDeps, type AskEvent } from '../services/ask.service.js';

const paramsSchema = z.object({ id: z.uuid() });
const bodySchema = z.object({
  question: z.string().trim().min(3).max(1000),
  // null is read like a missing id: start a new conversation.
  conversationId: z.uuid().nullish(),
  // Missing means DEFAULT_ASK_MODE.
  mode: z.enum(['simple', 'agent']).optional(),
});

/** One server-sent event: a name line, a data line, then an empty line. */
function sendEvent(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/** Sizes, ids and numbers only: never the question, the answer or the document text. */
class AnswerLog {
  #conversationId: string | null = null;
  #rewritten = false;
  #chunks = 0;
  #topScore: number | null = null;

  constructor(
    private readonly req: Request,
    private readonly questionLength: number,
    private readonly mode: string,
  ) {}

  record(event: AskEvent): void {
    if (event.event === 'meta') {
      this.#conversationId = event.data.conversationId;
      this.#rewritten = event.data.rewrittenQuestion !== null;
    }
    if (event.event === 'sources') {
      this.#chunks += event.data.length;
      this.#topScore ??= event.data[0]?.score ?? null;
    }
    if (event.event === 'done') {
      this.req.log.info(
        {
          mode: this.mode,
          questionLength: this.questionLength,
          conversationId: this.#conversationId,
          rewritten: this.#rewritten,
          chunks: this.#chunks,
          topScore: this.#topScore,
          steps: event.data.steps,
          toolCalls: event.data.toolCalls.length,
          usage: event.data.usage,
          latencyMs: event.data.latencyMs,
        },
        'question answered',
      );
    }
  }
}

export function askController(deps: AskDeps): RequestHandler {
  return async (req, res) => {
    const params = paramsSchema.safeParse(req.params);
    if (!params.success) throw new AppError(400, 'INVALID_ID', 'Document id must be a UUID');
    const body = bodySchema.safeParse(req.body);
    if (!body.success) throw new AppError(400, 'INVALID_INPUT', z.prettifyError(body.error));
    const { question, conversationId } = body.data;
    const mode = body.data.mode ?? deps.defaultMode ?? 'simple';

    // If the client goes away, stop the model too: nobody would read the rest.
    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) abort.abort();
    });

    const events = answerQuestion(
      deps,
      params.data.id,
      { question, conversationId: conversationId ?? undefined, mode },
      { signal: abort.signal, logger: req.log },
    );
    // Wait for the first event before sending headers: errors until then become JSON errors.
    const first = await events.next();

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    const log = new AnswerLog(req, question.length, mode);
    const send = (event: AskEvent) => {
      sendEvent(res, event.event, event.data);
      log.record(event);
    };
    try {
      if (!first.done) send(first.value);
      for await (const event of events) send(event);
    } catch (err) {
      // Headers are already sent, so the error must travel as an event.
      req.log.error({ err }, 'answer stream failed');
      if (!abort.signal.aborted) {
        sendEvent(res, 'error', {
          code: 'ANSWER_FAILED',
          message: 'The answer could not be completed',
        });
      }
    }
    res.end();
  };
}
