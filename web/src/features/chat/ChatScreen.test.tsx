import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../../api/apiContext';
import { createApi } from '../../api/client';
import { createMockFetch } from '../../api/mock/mockFetch';
import { ChatScreen } from './ChatScreen';

const HOTEL = 'How much is a hotel night?';
const DROPPED = 'The connection dropped before the answer finished.';
const RATE_LIMITED = 'Too many requests. Try again in a moment.';

/** A chat on a ready mock document; `asks` collects the body of every question sent. */
async function setup(tokenDelayMs = 1) {
  const mock = createMockFetch({
    maxUploadBytes: 1024,
    networkDelayMs: 0,
    processingMs: 0,
    tokenDelayMs,
  });
  const asks: { question: string; conversationId?: string }[] = [];
  const api = createApi((path, init) => {
    if (path.endsWith('/ask')) asks.push(JSON.parse(String(init?.body)) as (typeof asks)[number]);
    return mock(path, init);
  });
  const uploaded = await api.uploadDocument(
    new File(['Hello'], 'handbook.txt', { type: 'text/plain' }),
  );
  const document = await api.getDocument(uploaded.id);
  render(
    <ApiContext value={api}>
      <ChatScreen document={document} onNewDocument={vi.fn()} />
    </ApiContext>,
  );
  const input = screen.getByRole('textbox', { name: 'Your question' });
  return { user: userEvent.setup(), input, asks };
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
    const chip = within(turn).getByRole('button', { name: '[1] Page 7' });
    expect(chip).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(chip).toHaveFocus());
    expect(screen.getByRole('region', { name: '[1] Page 7' })).toHaveTextContent(
      'itemised receipt',
    );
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
    const { user, input } = await setup(50);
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
});
