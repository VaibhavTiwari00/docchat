import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import type { Source } from '../../api/types';
import { SourcesList } from './SourcesList';

const SOURCES: Source[] = [
  { chunkId: 'a', page: 3, snippet: 'Version 4.2 takes effect on 1 April 2026.', score: 0.82 },
  { chunkId: 'b', page: 7, snippet: 'Hotel stays are reimbursed up to Rs 4,500.', score: 0.751 },
];

/** SourcesList is controlled: this keeps its open passage, as a turn does. */
function Harness() {
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (chunkId: string) => setOpen((current) => (current === chunkId ? null : chunkId));
  return <SourcesList sources={SOURCES} open={open} onToggle={toggle} />;
}

describe('SourcesList', () => {
  it('shows a chip per source, with every passage hidden', () => {
    render(<Harness />);
    const chips = screen.getAllByRole('button');
    expect(chips.map((chip) => chip.textContent)).toEqual(['[1] Page 3', '[2] Page 7']);
    expect(chips[0]).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(/Version 4.2 takes effect/)).not.toBeVisible();
  });

  it('opens a passage, switches to another and closes it again', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const first = screen.getByRole('button', { name: '[1] Page 3' });
    const second = screen.getByRole('button', { name: '[2] Page 7' });

    await user.click(first);
    expect(first).toHaveAttribute('aria-expanded', 'true');
    const passage = screen.getByRole('region', { name: '[1] Page 3' });
    expect(passage).toHaveTextContent('Version 4.2 takes effect on 1 April 2026.');
    expect(passage).toHaveTextContent('Page 3 · match 0.82');

    await user.click(second);
    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(/Hotel stays/)).toBeVisible();
    expect(screen.getByText(/Version 4.2/)).not.toBeVisible();

    await user.click(second);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('keeps a passage open by its chunk, not by its position', () => {
    const noop = () => {};
    const { rerender } = render(<SourcesList sources={SOURCES} open="b" onToggle={noop} />);
    expect(screen.getByText(/Hotel stays/)).toBeVisible();

    // A retried answer brings other passages: none of them opens in b's place.
    const retried: Source[] = [
      { chunkId: 'c', page: 2, snippet: 'Travel must be booked through the portal.', score: 0.8 },
      { chunkId: 'd', page: 5, snippet: 'Meals are covered up to Rs 900 a day.', score: 0.7 },
    ];
    rerender(<SourcesList sources={retried} open="b" onToggle={noop} />);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('renders nothing when there are no sources', () => {
    const { container } = render(<SourcesList sources={[]} open={null} onToggle={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
