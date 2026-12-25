import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AnswerDetails } from './Activity';
import { chatReducer, initialChatState, type Turn } from './chatReducer';

const agentTurn = (): Turn => {
  const [turn] = chatReducer(initialChatState, { type: 'ask', turnId: 't', question: 'Q?' }).turns;
  if (!turn) throw new Error('no turn');
  return {
    ...turn,
    mode: 'agent',
    tools: [{ name: 'get_page', status: 'finished', input: { page: 7 }, ok: true }],
  };
};

const done = {
  answer: 'x',
  usage: { inputTokens: 1234, outputTokens: 56 },
  latencyMs: 2412,
  toolCalls: [{ name: 'get_page', ms: 260 }],
  steps: 2,
};

describe('AnswerDetails', () => {
  it('is a closed disclosure button that opens the panel it controls', async () => {
    const user = userEvent.setup();
    render(<AnswerDetails turn={agentTurn()} done={done} />);
    const toggle = screen.getByRole('button', { name: 'How this was answered' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const panel = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(panel).not.toBeNull();
    expect(panel).not.toBeVisible();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(panel).toBeVisible();
    expect(screen.getByText('Read page 7').closest('li')).toHaveTextContent('Read page 7 260 ms');
    expect(screen.getByText('Time').nextSibling).toHaveTextContent('2.4 s');
    expect(screen.getByText('Tokens').nextSibling).toHaveTextContent('1,234 in, 56 out');
    expect(panel).not.toHaveTextContent('·');

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(panel).not.toBeVisible();
  });
});
