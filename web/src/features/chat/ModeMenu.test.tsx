import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { AskMode } from '../../api/types';
import { loadMode, saveMode } from './answerMode';
import { ModeMenu } from './ModeMenu';

/** The menu between two other controls, keeping its mode as the chat screen does. */
function Harness({ onChange }: { onChange: (mode: AskMode) => void }) {
  const [mode, setMode] = useState<AskMode>('simple');
  return (
    <>
      <button type="button">Before</button>
      <ModeMenu
        mode={mode}
        onChange={(next) => {
          setMode(next);
          onChange(next);
        }}
      />
      <button type="button">After</button>
    </>
  );
}

async function openMenu() {
  const onChange = vi.fn();
  const user = userEvent.setup();
  render(<Harness onChange={onChange} />);
  const trigger = screen.getByRole('button', { name: 'Answer mode: Simple' });
  await user.click(trigger);
  return { user, trigger, onChange };
}

describe('ModeMenu', () => {
  it('opens on the chosen mode, and Escape closes it and gives focus back', async () => {
    const { user, trigger } = await openMenu();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('group', { name: 'Answer mode' })).toBeVisible();
    const simple = screen.getByRole('radio', { name: 'Simple' });
    expect(simple).toBeChecked();
    expect(simple).toHaveFocus();
    expect(simple).toHaveAccessibleDescription('One search, fastest.');

    await user.keyboard('{Escape}');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('switches with the arrow keys and stays open; a click picks and closes', async () => {
    const { user, trigger, onChange } = await openMenu();
    await user.keyboard('{ArrowDown}');
    expect(onChange).toHaveBeenLastCalledWith('agent');
    expect(screen.getByRole('radio', { name: 'Agent' })).toBeChecked();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    await user.click(screen.getByText('One search, fastest.'));
    expect(onChange).toHaveBeenLastCalledWith('simple');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Answer mode: Simple' })).toBe(trigger);
  });

  it('closes on a press outside it, and when Tab moves on', async () => {
    const { user, trigger } = await openMenu();
    await user.click(screen.getByRole('button', { name: 'Before' }));
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Before' })).toHaveFocus();

    await user.click(trigger);
    await user.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('answer mode storage', () => {
  it('remembers the mode across visits, and falls back to simple for anything else', () => {
    expect(loadMode()).toBe('simple');
    saveMode('agent');
    expect(loadMode()).toBe('agent');
    localStorage.setItem('docchat.mode', JSON.stringify('turbo'));
    expect(loadMode()).toBe('simple');
    localStorage.setItem('docchat.mode', '{not json');
    expect(loadMode()).toBe('simple');
  });

  it('treats storage that refuses access as nothing saved', () => {
    const refuse = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };
    const reads = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    const writes = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    expect(() => saveMode('agent')).not.toThrow();
    expect(loadMode()).toBe('simple');
    reads.mockRestore();
    writes.mockRestore();
  });
});
