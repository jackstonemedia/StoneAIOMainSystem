import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Menu, ContextMenu } from '../Menu';
import { Tooltip } from '../Tooltip';
import { Button } from '../Button';
import { Modal } from '../panels';

const groups = (onSelect = vi.fn()) => [
  {
    label: 'Filter and sort',
    items: [
      { id: 'all', label: 'All', checked: true, onSelect },
      { id: 'unread', label: 'Unread', checked: false, hint: 'U', onSelect },
      { id: 'archived', label: 'Archived', checked: false, disabled: true, onSelect },
    ],
  },
];

describe('Menu keyboard behaviour', () => {
  it('focuses the checked item on open, arrows wrap and skip disabled, Escape returns focus', () => {
    render(<Menu label="View" groups={groups()} />);
    const trigger = screen.getByRole('button', { name: /View/ });
    fireEvent.click(trigger);
    const all = screen.getByRole('menuitemradio', { name: /All/ });
    expect(all).toHaveAttribute('aria-checked', 'true');
    expect(document.activeElement).toBe(all);
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: /Unread/ }));
    // Disabled Archived is skipped; wraps back to All.
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(all);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('type-ahead jumps, hint renders, selection fires and closes', () => {
    const onSelect = vi.fn();
    render(<Menu label="View" groups={groups(onSelect)} />);
    fireEvent.click(screen.getByRole('button', { name: /View/ }));
    fireEvent.keyDown(document, { key: 'u' });
    const unread = screen.getByRole('menuitemradio', { name: /Unread/ });
    expect(document.activeElement).toBe(unread);
    expect(unread.textContent).toContain('U');
    fireEvent.click(unread);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('ContextMenu', () => {
  it('renders at a point, Escape closes', () => {
    const onClose = vi.fn();
    render(<ContextMenu x={40} y={40} label="Row actions" groups={groups()} onClose={onClose} />);
    expect(screen.getByRole('menu', { name: 'Row actions' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Tooltip', () => {
  it('shows on focus with aria-describedby, hides on blur', async () => {
    render(
      <Tooltip label="Archive (E)">
        <Button aria-label="Archive">A</Button>
      </Tooltip>,
    );
    const btn = screen.getByRole('button', { name: 'Archive' });
    fireEvent.focus(btn);
    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('Archive (E)'));
    expect(btn.getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);
    fireEvent.blur(btn);
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });
});

describe('Modal dialog behaviour', () => {
  it('focuses first field, Escape closes', () => {
    const onClose = vi.fn();
    render(
      <Modal open title="New email" onClose={onClose}>
        <input aria-label="Recipient" />
      </Modal>,
    );
    expect(screen.getByRole('dialog', { name: 'New email' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Recipient'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
