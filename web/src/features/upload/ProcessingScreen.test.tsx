import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../../api/apiContext';
import { createApi } from '../../api/client';
import { createMockFetch } from '../../api/mock/mockFetch';
import { processing } from '../../copy';
import { ProcessingScreen } from './ProcessingScreen';

async function setup(filename: string, onRetry?: () => void) {
  const api = createApi(
    createMockFetch({ maxUploadBytes: 1024, networkDelayMs: 0, processingMs: 40 }),
  );
  const document =
    filename === 'gone.pdf'
      ? { id: 'gone', filename }
      : await api.uploadDocument(new File(['Hello'], filename, { type: 'text/plain' }));
  const onReady = vi.fn();
  render(
    <ApiContext value={api}>
      <ProcessingScreen
        document={document}
        onReady={onReady}
        onRetry={onRetry}
        onStartOver={vi.fn()}
        pollIntervalMs={10}
      />
    </ApiContext>,
  );
  return { onReady };
}

describe('ProcessingScreen', () => {
  it('says it is reading, then hands over the ready document', async () => {
    const { onReady } = await setup('notes.txt');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('notes.txt');
    expect(screen.getByRole('status')).toHaveTextContent(processing.status);
    await waitFor(() =>
      expect(onReady).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'ready', page_count: 1 }),
      ),
    );
  });

  it('shows why processing failed and offers to try again', async () => {
    const onRetry = vi.fn();
    await setup('will-fail.txt', onRetry);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No readable text was found in this file',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('stops polling and explains when the document no longer exists', async () => {
    await setup('gone.pdf');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This document is no longer available. Upload it again.',
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.getByText(processing.failed)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change document' })).toBeInTheDocument();
  });

  it('draws the page being read without inline styles and hides it from screen readers', async () => {
    await setup('notes.txt');
    const page = document.querySelector('[aria-hidden="true"]');
    expect(page?.children).toHaveLength(8);
    expect(document.querySelector('section [style]')).toBeNull();
  });
});
