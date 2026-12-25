import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { hideOpenMarkers, parseInline, parseMarkdown, toPlainText } from '../../lib/markdown';
import { Markdown } from './Markdown';

const cite = (n: number) => <sup data-testid="cite">{n}</sup>;

describe('Markdown', () => {
  it('renders bold, italics, code and lists', () => {
    const text = 'Intro **bold**, *soft* and `code`.\n\n- one\n\n- two\n\n3. three\n4. four';
    const { container } = render(<Markdown text={text} renderCite={cite} />);
    expect(container.querySelector('strong')).toHaveTextContent('bold');
    expect(container.querySelector('em')).toHaveTextContent('soft');
    expect(container.querySelector('code')).toHaveTextContent('code');
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'one',
      'two',
      'three',
      'four',
    ]);
    expect(container.querySelectorAll('ul > li')).toHaveLength(2);
    expect(container.querySelector('ol')).toHaveAttribute('start', '3');
  });

  it('shows HTML and unsafe links as plain text', () => {
    const text =
      '<img src=x onerror="alert(1)"> <script>alert(1)</script> [run](javascript:alert(1)) ' +
      '[site](https://example.com/a_(b))';
    const { container } = render(<Markdown text={text} renderCite={cite} />);
    expect(container.querySelector('img, script')).toBeNull();
    expect(container).toHaveTextContent(
      '<img src=x onerror="alert(1)"> <script>alert(1)</script> run site',
    );
    const link = screen.getByRole('link', { name: 'site' });
    expect(link).toHaveAttribute('href', 'https://example.com/a_(b)');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('hands every citation to renderCite', () => {
    render(<Markdown text="Rs 4,500 a night [1], see also [2, 3]." renderCite={cite} />);
    expect(screen.getAllByTestId('cite').map((c) => c.textContent)).toEqual(['1', '2', '3']);
  });

  it('copes with half-streamed markdown', () => {
    const { container } = render(
      <Markdown text={'Some **bold\n\n```\nconst x'} renderCite={cite} />,
    );
    expect(container.querySelector('p')).toHaveTextContent('Some **bold');
    expect(container.querySelector('pre')).toHaveTextContent('const x');
  });

  it('hides a bold or code marker that is still open while streaming', () => {
    const { container, rerender } = render(
      <Markdown text="The cap is **Rs 4,5" renderCite={cite} streaming />,
    );
    expect(container).toHaveTextContent(/^The cap is Rs 4,5$/);

    rerender(<Markdown text="The cap is **Rs 4,500** a night" renderCite={cite} streaming />);
    expect(container.querySelector('strong')).toHaveTextContent('Rs 4,500');

    // A finished answer keeps a real stray marker.
    rerender(<Markdown text="The cap is **Rs 4,5" renderCite={cite} />);
    expect(container).toHaveTextContent('The cap is **Rs 4,5');
  });
});

describe('hideOpenMarkers', () => {
  it('drops only an unmatched opener on the last line', () => {
    expect(hideOpenMarkers('Run `npm ru')).toBe('Run npm ru');
    expect(hideOpenMarkers('**Done** and **half')).toBe('**Done** and half');
    expect(hideOpenMarkers('**a**\n\nAll closed')).toBe('**a**\n\nAll closed');
  });

  it('leaves an open code fence alone', () => {
    expect(hideOpenMarkers('```\nconst a = `x')).toBe('```\nconst a = `x');
  });
});

describe('toPlainText', () => {
  it('drops the markup, for screen reader announcements', () => {
    expect(toPlainText(parseMarkdown('**Rs 4,500** a night [1].\n\n- one\n- two'))).toBe(
      'Rs 4,500 a night [1]. one two',
    );
  });
});

describe('parseMarkdown', () => {
  it('needs bold and italic text to touch its stars', () => {
    expect(parseInline('**a** and ** loose** and *b* and 5 * 3 * 2')).toEqual([
      { type: 'strong', children: [{ type: 'text', text: 'a' }] },
      { type: 'text', text: ' and ** loose** and ' },
      { type: 'em', children: [{ type: 'text', text: 'b' }] },
      { type: 'text', text: ' and 5 * 3 * 2' },
    ]);
  });

  it('treats horizontal rules as a break, not as text or a list', () => {
    expect(parseMarkdown('One\n\n---\n\n* * *\n\nTwo').map((block) => block.type)).toEqual([
      'paragraph',
      'paragraph',
    ]);
  });
});
