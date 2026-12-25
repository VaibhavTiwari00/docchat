import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RailDocument } from '../Rail/RailDocument';
import { DeskLayout } from './DeskLayout';

describe('DeskLayout', () => {
  it('puts the rail in the banner and the content in a focusable main', () => {
    render(
      <DeskLayout rail={<span>Rail</span>}>
        <h1>Page</h1>
      </DeskLayout>,
    );
    expect(screen.getByRole('banner')).toHaveTextContent('Rail');
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(main).toHaveTextContent('Page');
  });

  it('renders the aside slot only when given', () => {
    const { rerender } = render(<DeskLayout rail={null}>Page</DeskLayout>);
    expect(screen.queryByText('Aside')).not.toBeInTheDocument();
    rerender(
      <DeskLayout rail={null} aside={<p>Aside</p>}>
        Page
      </DeskLayout>,
    );
    expect(screen.getByText('Aside')).toBeInTheDocument();
    expect(screen.getByRole('main')).not.toHaveTextContent('Aside');
  });
});

describe('RailDocument', () => {
  it('shows the name, the page count and the status', () => {
    render(<RailDocument name="report.pdf" pages={12} status="ready" />);
    const block = screen.getByRole('region', { name: 'Document' });
    expect(block).toHaveTextContent('report.pdf');
    expect(block).toHaveTextContent('12 pages');
    expect(block).toHaveTextContent('Ready');
  });

  it('says "1 page" for one page and nothing when the count is unknown', () => {
    const { rerender } = render(<RailDocument name="a.pdf" pages={1} status="ready" />);
    expect(screen.getByText('1 page')).toBeInTheDocument();
    rerender(<RailDocument name="notes.txt" pages={null} status="reading" />);
    expect(screen.queryByText(/page/)).not.toBeInTheDocument();
    expect(screen.getByText('Reading')).toBeInTheDocument();
  });
});
