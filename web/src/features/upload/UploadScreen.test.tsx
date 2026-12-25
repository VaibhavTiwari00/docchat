import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../../api/apiContext';
import { createApi } from '../../api/client';
import { createMockFetch } from '../../api/mock/mockFetch';
import { UploadScreen } from './UploadScreen';

function setup() {
  const api = createApi(
    createMockFetch({ maxUploadBytes: 1024, networkDelayMs: 0, processingMs: 0 }),
  );
  const onUploaded = vi.fn();
  render(
    <ApiContext value={api}>
      <UploadScreen onUploaded={onUploaded} />
    </ApiContext>,
  );
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('no file input');
  // applyAccept: false lets the test pick files that the picker itself would hide.
  return { input, onUploaded, user: userEvent.setup({ applyAccept: false }) };
}

describe('UploadScreen', () => {
  it('rejects a file of the wrong type before uploading it', async () => {
    const { input, onUploaded, user } = setup();
    await user.upload(input, new File(['x'], 'report.docx'));
    expect(screen.getByRole('alert')).toHaveTextContent('“report.docx” is not a PDF or .txt file.');
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it('uploads a valid file and hands over the new document', async () => {
    const { input, onUploaded, user } = setup();
    const file = new File(['Hello'], 'notes.txt', { type: 'text/plain' });
    await user.upload(input, file);
    await waitFor(() =>
      expect(onUploaded).toHaveBeenCalledWith(
        expect.objectContaining({ filename: 'notes.txt', status: 'processing' }),
        file,
      ),
    );
  });

  it('shows a rate limit from the API with a way to try again', async () => {
    const { input, user } = setup();
    await user.upload(input, new File(['Hello'], 'ratelimit.txt', { type: 'text/plain' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many requests. Try again in a moment.',
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
