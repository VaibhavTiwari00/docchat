import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('App', () => {
  it('renders the page landmarks and a skip link to the main content', () => {
    render(<App />);
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main');
    expect(screen.getByRole('banner')).toHaveTextContent('DocChat');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Add a document');
  });

  it('shows the brand in the banner without making it a heading', () => {
    render(<App />);
    const banner = screen.getByRole('banner');
    expect(within(banner).getByText('DocChat')).toBeInTheDocument();
    expect(within(banner).queryByRole('heading')).not.toBeInTheDocument();
  });
});
