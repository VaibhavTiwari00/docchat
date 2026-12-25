import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Source } from '../../api/types';
import { SourcesPanel } from './SourcesPanel';

const SOURCES: Source[] = [
  { chunkId: 'a', page: 3, snippet: 'Version 4.2 takes effect on 1 April 2026.', score: 0.82 },
  { chunkId: 'b', page: 7, snippet: 'Hotel stays are reimbursed up to Rs 4,500.', score: 0.751 },
];

/** The panel is controlled: this keeps the selection and the focus requests, as ChatScreen does. */
function Harness({ sources = SOURCES }: { sources?: Source[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [request, setRequest] = useState(0);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setSelected('b');
          setRequest((n) => n + 1);
        }}
      >
        Cite 2
      </button>
      <SourcesPanel
        sources={sources}
        selectedChunkId={selected}
        onSelect={setSelected}
        focusRequest={request}
        question="How much is a hotel night?"
      />
    </>
  );
}

const card = (name: string) => screen.getByRole('listitem', { name });

/** Sets whether the window is narrower than 1100px, where the panel is a drawer or sheet. */
function screenWidth(narrow: boolean) {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({ matches: narrow && query.includes('max-width'), media: query }) as MediaQueryList,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SourcesPanel', () => {
  it('shows a card per source under its heading, with none selected', () => {
    render(<Harness />);
    const panel = screen.getByRole('region', { name: 'Sources' });
    expect(within(panel).getByRole('heading', { level: 2 })).toHaveTextContent('Sources');
    expect(
      within(panel)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Page 3Version 4.2 takes effect on 1 April 2026.Match 0.82',
      'Page 7Hotel stays are reimbursed up to Rs 4,500.Match 0.75',
    ]);
    expect(card('Source 1, page 3')).toHaveAttribute('data-chunk-id', 'a');
    expect(card('Source 1, page 3')).not.toHaveAttribute('aria-current');
    expect(panel.querySelector('mark')).toBeNull();
    expect(within(panel).getByText('For: How much is a hotel night?')).toBeInTheDocument();
  });

  it('selects a card, marks its whole snippet, and switches to another', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(card('Source 1, page 3'));
    expect(card('Source 1, page 3')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByText('Version 4.2 takes effect on 1 April 2026.').tagName).toBe('MARK');

    await user.click(card('Source 2, page 7'));
    expect(card('Source 1, page 3')).not.toHaveAttribute('aria-current');
    expect(card('Source 2, page 7')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByText('Hotel stays are reimbursed up to Rs 4,500.').tagName).toBe('MARK');
    expect(screen.getAllByText(/./, { selector: 'mark' })).toHaveLength(1);
  });

  it('keeps a card selected by its chunk, not by its position', () => {
    const noop = () => {};
    const { rerender } = render(
      <SourcesPanel sources={SOURCES} selectedChunkId="b" onSelect={noop} focusRequest={0} />,
    );
    expect(card('Source 2, page 7')).toHaveAttribute('aria-current', 'true');

    // A retried answer brings other passages: none of them is selected in b's place.
    const retried: Source[] = [
      { chunkId: 'c', page: 2, snippet: 'Travel must be booked through the portal.', score: 0.8 },
      { chunkId: 'd', page: 5, snippet: 'Meals are covered up to Rs 900 a day.', score: 0.7 },
    ];
    rerender(
      <SourcesPanel sources={retried} selectedChunkId="b" onSelect={noop} focusRequest={0} />,
    );
    expect(screen.queryByRole('listitem', { current: true })).not.toBeInTheDocument();
    expect(document.querySelector('mark')).toBeNull();
  });

  it('ends a full 200-character snippet with an ellipsis', () => {
    const long = 'x'.repeat(200);
    render(
      <SourcesPanel
        sources={[{ chunkId: 'a', page: 1, snippet: long, score: 0.5 }]}
        selectedChunkId={null}
        onSelect={() => {}}
        focusRequest={0}
      />,
    );
    expect(card('Source 1, page 1')).toHaveTextContent(`${long}…`);
  });

  it('shows a quiet note when there are no sources', () => {
    render(<Harness sources={[]} />);
    expect(screen.getByRole('region', { name: 'Sources' })).toHaveTextContent(
      'The pages an answer cites appear here.',
    );
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sources (0)' })).toBeInTheDocument();
  });

  it('focuses the selected card after an activation', async () => {
    screenWidth(false);
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Cite 2' }));
    await waitFor(() => expect(card('Source 2, page 7')).toHaveFocus());
    expect(card('Source 2, page 7')).toHaveAttribute('aria-current', 'true');
    // On desktop the panel is inline: nothing opens.
    expect(screen.getByRole('button', { name: 'Sources (2)' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('opens as a drawer on an activation below 1100px; Escape closes it and returns focus', async () => {
    screenWidth(true);
    const user = userEvent.setup();
    render(<Harness />);
    const cite = screen.getByRole('button', { name: 'Cite 2' });
    const toggle = screen.getByRole('button', { name: 'Sources (2)' });
    await user.click(cite);
    await waitFor(() => expect(card('Source 2, page 7')).toHaveFocus());
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await user.keyboard('{Escape}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(cite).toHaveFocus();
  });

  it('opens from its toggle, and the close button closes it and returns focus', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const toggle = screen.getByRole('button', { name: 'Sources (2)' });
    expect(toggle).toHaveAttribute('aria-controls', expect.any(String));
    const sheet = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(sheet).toContainElement(card('Source 1, page 3'));

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { name: 'Sources' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Close sources' }));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();

    await user.click(toggle);
    await user.keyboard('{Escape}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });
});
