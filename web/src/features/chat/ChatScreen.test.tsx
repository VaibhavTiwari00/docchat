import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../../api/apiContext';
import { createApi, type Api } from '../../api/client';
import { createMockFetch } from '../../api/mock/mockFetch';
import type { AskRequest } from '../../api/types';
import { ChatScreen } from './ChatScreen';
import { saveConversation } from './savedConversation';

const HOTEL = 'How much is a hotel night?';
const DROPPED = 'The connection dropped before the answer finished.';
const RATE_LIMITED = 'Too many requests. Try again in a moment.';
const CHAT_GONE = 'Your earlier chat is no longer available.';
const SAVED_KEY = 'docchat.conversation';
const READY = 'Ready. Ask a question about handbook.txt.';

interface Options {
  tokenDelayMs?: number;
  /** Runs before the chat opens, as an earlier visit would: e.g. saves a conversation. */
  before?: (api: Api, documentId: string) => Promise<void>;
  /** Answers a request itself instead of the mock, when it returns a response. */
  intercept?: (path: string) => Response | Promise<Response> | undefined;
  onDocumentGone?: (message: string) => void;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** A chat on a ready mock document; `asks` collects the body of every question sent. */
async function setup({ tokenDelayMs = 1, before, intercept, onDocumentGone }: Options = {}) {
  const mock = createMockFetch({
    maxUploadBytes: 1024,
    networkDelayMs: 0,
    processingMs: 0,
    tokenDelayMs,
  });
  const asks: AskRequest[] = [];
  const api = createApi(async (path, init) => {
    if (path.endsWith('/ask')) asks.push(JSON.parse(String(init?.body)) as AskRequest);
    return (await intercept?.(path)) ?? mock(path, init);
  });
  const uploaded = await api.uploadDocument(
    new File(['Hello'], 'handbook.txt', { type: 'text/plain' }),
  );
  const document = await api.getDocument(uploaded.id);
  await before?.(api, document.id);
  render(
    <ApiContext value={api}>
      <ChatScreen document={document} onNewDocument={vi.fn()} onDocumentGone={onDocumentGone} />
    </ApiContext>,
  );
  const input = screen.getByRole('textbox', { name: 'Your question' });
  return { user: userEvent.setup(), input, asks, documentId: document.id };
}

/** Asks one question straight through the API, as an earlier visit did; returns its chat. */
async function askOnce(api: Api, documentId: string, question: string): Promise<string> {
  let conversationId = '';
  for await (const event of api.ask(documentId, { question })) {
    if (event.type === 'meta') conversationId = event.data.conversationId;
  }
  return conversationId;
}

/** Waits until no answer is streaming: Stop has turned back into Ask. */
const answered = () => screen.findByRole('button', { name: 'Ask' }, { timeout: 3000 });

describe('ChatScreen', () => {
  it('streams an answer whose citation opens its source', async () => {
    const { user, input } = await setup();
    await user.type(input, `${HOTEL}{Enter}`);
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
    await answered();

    const turn = screen.getByRole('article');
    expect(within(turn).getByRole('heading', { level: 2 })).toHaveTextContent(HOTEL);
    expect(within(turn).getByText('Rs 4,500 per night', { selector: 'strong' })).toBeVisible();
    expect(screen.getByText(/^Answer: Hotel stays are reimbursed/)).toBeInTheDocument();

    await user.click(within(turn).getByRole('button', { name: 'Source 1, page 7' }));
    const card = screen.getByRole('listitem', { name: 'Source 1, page 7' });
    expect(card).toHaveAttribute('aria-current', 'true');
    await waitFor(() => expect(card).toHaveFocus());
    expect(card).toHaveTextContent('itemised receipt');
    expect(card.querySelector('mark')).toHaveTextContent(/^Hotel stays are reimbursed/);
  });

  it('previews a source when its citation is focused, without moving focus', async () => {
    const { user, input } = await setup();
    await user.type(input, `${HOTEL}{Enter}`);
    await answered();
    const turn = screen.getByRole('article');
    const cite = within(turn).getByRole('button', { name: 'Source 1, page 7' });
    const card = screen.getByRole('listitem', { name: 'Source 1, page 7' });
    expect(card).not.toHaveAttribute('aria-current');

    act(() => cite.focus());
    expect(card).toHaveAttribute('aria-current', 'true');
    expect(cite).toHaveFocus();
  });

  it('resets the panel to the latest answer when a new question is asked', async () => {
    const { user, input } = await setup();
    await user.type(input, `${HOTEL}{Enter}`);
    await answered();
    const [first] = screen.getAllByRole('article');
    if (!first) throw new Error('expected a turn');
    await user.click(within(first).getByRole('button', { name: 'Source 1, page 7' }));
    const panel = screen.getByRole('region', { name: 'Sources' });
    await waitFor(() =>
      expect(within(panel).getByRole('listitem', { name: 'Source 1, page 7' })).toHaveFocus(),
    );

    await user.type(input, 'How many leave days?{Enter}');
    await answered();
    expect(within(panel).getByText(/^For: How many leave days\?/)).toBeInTheDocument();
    expect(within(panel).getByRole('listitem', { name: 'Source 2, page 8' })).toBeInTheDocument();
    expect(within(panel).queryByRole('listitem', { current: true })).not.toBeInTheDocument();
  });

  it('makes a new line with Shift+Enter and counts characters', async () => {
    const { user, input } = await setup();
    await user.type(input, 'First line{Shift>}{Enter}{/Shift}second');
    expect(input).toHaveValue('First line\nsecond');
    expect(screen.getByText(/^17 \/ 1000/)).toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });

  it('keeps the partial answer when the connection drops, and Retry asks again', async () => {
    const { user, input, asks } = await setup();
    await user.type(input, `interrupt: ${HOTEL}{Enter}`);
    // The message also goes to the screen reader announcement, so look inside the turn.
    const turn = await screen.findByRole('article');
    expect(await within(turn).findByText(DROPPED)).toBeVisible();
    expect(within(turn).getByText(/^Hotel stays are/, { selector: 'p' })).toBeVisible();

    await user.click(within(turn).getByRole('button', { name: 'Retry' }));
    expect(asks).toHaveLength(2);
    expect(input).toHaveFocus();
    expect(await within(turn).findByText(DROPPED)).toBeVisible();
  });

  it('explains a rate limit, announces it and offers Retry', async () => {
    const { user, input } = await setup();
    await user.type(input, 'ratelimit test{Enter}');
    const turn = await screen.findByRole('article');
    expect(await within(turn).findByText(RATE_LIMITED)).toBeVisible();
    expect(within(turn).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByText(RATE_LIMITED, { selector: '[aria-live]' })).toBeInTheDocument();
  });

  it('stops an answer and gives the question box its focus back', async () => {
    const { user, input } = await setup({ tokenDelayMs: 50 });
    await user.type(input, `${HOTEL}{Enter}`);
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.getByText('Stopped.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
    expect(input).toHaveFocus();
  });

  it('sends the conversation id with follow-ups, until New chat drops it', async () => {
    const { user, input, asks } = await setup();
    await user.type(input, `${HOTEL}{Enter}`);
    await answered();
    await user.type(input, 'And in other cities?{Enter}');
    await answered();
    await user.click(screen.getByRole('button', { name: 'New chat' }));
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    await user.type(input, `${HOTEL}{Enter}`);
    await answered();

    expect(asks[0]?.conversationId).toBeUndefined();
    expect(asks[1]?.conversationId).toEqual(expect.any(String));
    expect(asks[2]?.conversationId).toBeUndefined();
  });

  it('notes the stand-alone question a follow-up was searched with', async () => {
    const { user, input } = await setup();
    await user.type(input, `${HOTEL}{Enter}`);
    await answered();
    await user.type(input, 'And in other cities?{Enter}');
    await answered();

    const [first, second] = screen.getAllByRole('article');
    if (!first || !second) throw new Error('expected two turns');
    expect(within(first).queryByText(/Searched for:/)).not.toBeInTheDocument();
    expect(
      within(second)
        .getByText(/Searched for:/)
        .closest('p'),
    ).toHaveTextContent(
      /^Searched for: And in other cities\? \(follow-up to: “How much is a hotel night\?”\)$/,
    );
  });

  it('answers in agent mode with live steps, then shows how in "How this was answered"', async () => {
    const { user, input, asks } = await setup();
    await user.click(screen.getByRole('button', { name: 'Answer mode: Simple' }));
    await user.click(screen.getByRole('radio', { name: 'Agent' }));
    expect(screen.getByRole('button', { name: 'Answer mode: Agent' })).toHaveFocus();

    await user.type(input, 'Hotel limit for 3 nights?{Enter}');
    const turn = await screen.findByRole('article');
    expect(await within(turn).findByText('Searching for “Hotel limit for 3 nights”')).toBeVisible();
    expect(await within(turn).findByText('Reading page 7')).toBeVisible();
    expect(screen.getByText('Reading page 7', { selector: '[aria-live]' })).toBeInTheDocument();
    expect(within(turn).getByText('Searched for “Hotel limit for 3 nights”')).toBeVisible();

    await answered();
    expect(within(turn).queryByRole('list', { name: 'Agent steps' })).not.toBeInTheDocument();
    const readPage = within(turn).getByText('Read page 7');
    expect(readPage).not.toBeVisible();
    await user.click(within(turn).getByText('How this was answered'));
    expect(readPage).toBeVisible();
    expect(readPage.closest('li')).toHaveTextContent('Read page 7 260 ms');
    expect(within(turn).getByText('Calculated 4500 * 3')).toBeVisible();
    expect(within(turn).getByText('Steps').nextSibling).toHaveTextContent('4');

    expect(asks[0]).toMatchObject({ question: 'Hotel limit for 3 nights?', mode: 'agent' });
    expect(localStorage.getItem('docchat.mode')).toBe('"agent"');
  });

  it('marks a failed tool call, and simple answers explain their one search', async () => {
    const { user, input } = await setup();
    await user.type(input, `${HOTEL}{Enter}`);
    await answered();
    const simple = screen.getByRole('article');
    await user.click(within(simple).getByText('How this was answered'));
    expect(within(simple).getByText('One search, 1 passage')).toBeVisible();
    expect(within(simple).getByText('Tokens').nextSibling).toHaveTextContent(
      /^[\d,]+ in, \d+ out$/,
    );

    await user.click(screen.getByRole('button', { name: 'New chat' }));
    await user.click(screen.getByRole('button', { name: 'Answer mode: Simple' }));
    await user.click(screen.getByRole('radio', { name: 'Agent' }));
    await user.type(input, 'Hotel stays, toolfail{Enter}');
    await answered();
    const agent = screen.getByRole('article');
    await user.click(within(agent).getByText('How this was answered'));
    expect(within(agent).getByText('Read page 99').closest('li')).toHaveTextContent(
      'Read page 99 failed',
    );
  });
});

describe('ChatScreen after a refresh', () => {
  it('brings back the saved conversation, whose follow-ups keep their context', async () => {
    let saved = '';
    const { user, input, asks } = await setup({
      before: async (api, documentId) => {
        saved = await askOnce(api, documentId, HOTEL);
        saveConversation(documentId, saved);
      },
    });
    // Restoring shows a quiet line, not the empty chat, and the question box waits.
    expect(screen.getByText('Opening your earlier chat…')).toBeInTheDocument();
    expect(screen.queryByText(READY)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();

    const turn = await screen.findByRole('article');
    expect(within(turn).getByRole('heading', { level: 2 })).toHaveTextContent(HOTEL);
    expect(within(turn).getByText('Rs 4,500 per night', { selector: 'strong' })).toBeVisible();
    expect(within(turn).queryByText('How this was answered')).not.toBeInTheDocument();
    expect(
      screen.getByText('Your earlier chat is back.', { selector: '[aria-live]' }),
    ).toBeInTheDocument();
    await user.click(within(turn).getByRole('button', { name: 'Source 1, page 7' }));
    const card = screen.getByRole('listitem', { name: 'Source 1, page 7' });
    expect(card).toHaveAttribute('aria-current', 'true');
    // The card takes focus a frame later. Typing before then would send the rest of the
    // keys, Enter included, to the card instead of the question box.
    await waitFor(() => expect(card).toHaveFocus());

    await user.type(input, 'And in other cities?{Enter}');
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
    await answered();
    expect(asks.at(-1)?.conversationId).toBe(saved);
    expect(screen.getAllByRole('article')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'New chat' }));
    expect(sessionStorage.getItem(SAVED_KEY)).toBeNull();
  });

  it('shows a question whose answer was not saved, and can ask it again', async () => {
    let saved = '';
    const { user } = await setup({
      before: async (api, documentId) => {
        saved = await askOnce(api, documentId, 'How many leave days?');
        saveConversation(documentId, saved);
      },
      // The stored answer is missing, as when the stream failed after the question was saved.
      intercept: (path) =>
        path.endsWith(`/conversations/${saved}`)
          ? json(200, {
              conversationId: saved,
              messages: [{ role: 'user', content: 'How many leave days?' }],
            })
          : undefined,
    });
    const turn = await screen.findByRole('article');
    expect(within(turn).getByText('No answer was saved for this question.')).toBeVisible();

    await user.click(within(turn).getByRole('button', { name: 'Ask again' }));
    await answered();
    expect(
      within(turn).getByText('1.75 days of paid leave a month', { selector: 'strong' }),
    ).toBeVisible();
    expect(
      within(turn).queryByText('No answer was saved for this question.'),
    ).not.toBeInTheDocument();
  });

  it('starts fresh with a notice when the saved conversation is gone', async () => {
    const { user } = await setup({
      before: async (_api, documentId) => saveConversation(documentId, 'deleted-chat'),
    });
    const notice = await screen.findByText(CHAT_GONE, { selector: 'p:not([aria-live])' });
    expect(notice).toBeVisible();
    expect(screen.getByText(CHAT_GONE, { selector: '[aria-live]' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: READY })).toBeVisible();
    expect(sessionStorage.getItem(SAVED_KEY)).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(notice).not.toBeInTheDocument();
  });

  it('offers to try again when the conversation cannot be loaded', async () => {
    let calls = 0;
    let saved = '';
    const { user } = await setup({
      before: async (api, documentId) => {
        saved = await askOnce(api, documentId, HOTEL);
        saveConversation(documentId, saved);
      },
      intercept: (path) => {
        if (!path.includes('/conversations/') || ++calls > 1) return undefined;
        throw new TypeError('Failed to fetch');
      },
    });
    expect(
      await screen.findByText(/DocChat can’t be reached/, { selector: 'p:not([aria-live])' }),
    ).toHaveTextContent('Your earlier chat couldn’t be loaded. DocChat can’t be reached.');
    // A network problem keeps the saved id, so a later refresh can still bring it back.
    expect(sessionStorage.getItem(SAVED_KEY)).toContain(saved);

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('article')).toHaveTextContent(HOTEL);
  });

  it('hands over to the upload screen when the document itself is gone', async () => {
    const onDocumentGone = vi.fn();
    await setup({
      before: async (_api, documentId) => saveConversation(documentId, 'any'),
      intercept: (path) =>
        path.includes('/conversations/')
          ? json(404, { error: { code: 'DOCUMENT_NOT_FOUND', message: 'Document not found' } })
          : undefined,
      onDocumentGone,
    });
    await waitFor(() =>
      expect(onDocumentGone).toHaveBeenCalledWith(
        'This document is no longer available. Upload it again.',
      ),
    );
  });
});
