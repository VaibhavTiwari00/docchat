import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import {
  answerQuestion,
  type AskDeps,
  type DoneData,
  type Source,
} from '../services/ask.service.js';

const paramsSchema = z.object({ id: z.uuid() });
const bodySchema = z.object({ question: z.string().trim().min(3).max(1000) });

/** One server-sent event: a name line, a data line, then an empty line. */
function sendEvent(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/** Sizes and numbers only: never the question or the document text. */
function logAnswer(req: Request, question: string, sources: Source[], done: DoneData): void {
  req.log.info(
    {
      questionLength: question.length,
      chunks: sources.length,
      topScore: sources[0]?.score ?? null,
      usage: done.usage,
      latencyMs: done.latencyMs,
    },
    'question answered',
  );
}

export function askController(deps: AskDeps): RequestHandler {
  return async (req, res) => {
    const params = paramsSchema.safeParse(req.params);
    if (!params.success) throw new AppError(400, 'INVALID_ID', 'Document id must be a UUID');
    const body = bodySchema.safeParse(req.body);
    if (!body.success) throw new AppError(400, 'INVALID_INPUT', z.prettifyError(body.error));
    const { question } = body.data;

    // If the client goes away, stop the model too: nobody would read the rest.
    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) abort.abort();
    });

    const events = answerQuestion(deps, params.data.id, question, abort.signal);
    // Wait for the first event before sending headers: errors until then become JSON errors.
    const first = await events.next();
    const sources = !first.done && first.value.event === 'sources' ? first.value.data : [];

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    try {
      if (!first.done) sendEvent(res, first.value.event, first.value.data);
      for await (const { event, data } of events) {
        sendEvent(res, event, data);
        if (event === 'done') logAnswer(req, question, sources, data);
      }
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
