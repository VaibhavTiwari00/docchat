import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentInfo } from '../../api/types';
import { DocumentRail } from './DocumentRail';

const document = {
  id: 'doc-1',
  filename: 'report.pdf',
  status: 'ready',
  page_count: 12,
} as DocumentInfo;

function renderRail(newChatDisabled = false) {
  const props = {
    onNewChat: vi.fn(),
    onChangeDocument: vi.fn(),
    onModeChange: vi.fn(),
  };
  render(
    <DocumentRail document={document} newChatDisabled={newChatDisabled} mode="simple" {...props} />,
  );
  return props;
}

describe('DocumentRail', () => {
  it('shows the brand, the document and its page count', () => {
    renderRail();
    expect(screen.getByText('DocChat')).toBeInTheDocument();
    const block = screen.getByRole('region', { name: 'Document' });
    expect(block).toHaveTextContent('report.pdf');
    expect(block).toHaveTextContent('12 pages');
    expect(block).toHaveTextContent('Ready');
  });

  it('runs New chat and Change document', async () => {
    const user = userEvent.setup();
    const props = renderRail();
    await user.click(screen.getByRole('button', { name: 'New chat' }));
    await user.click(screen.getByRole('button', { name: 'Change document' }));
    expect(props.onNewChat).toHaveBeenCalledOnce();
    expect(props.onChangeDocument).toHaveBeenCalledOnce();
  });

  it('disables New chat when asked', () => {
    renderRail(true);
    expect(screen.getByRole('button', { name: 'New chat' })).toBeDisabled();
  });

  it('holds the answer mode setting', async () => {
    const user = userEvent.setup();
    const props = renderRail();
    await user.click(screen.getByRole('button', { name: 'Answer mode: Simple' }));
    await user.click(screen.getByRole('radio', { name: 'Agent' }));
    expect(props.onModeChange).toHaveBeenCalledWith('agent');
  });
});
