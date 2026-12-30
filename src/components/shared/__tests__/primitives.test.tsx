import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AnchoredPopover, CommandPalette, DropdownMenu, StoneDialog, StoneTooltip, TooltipGroup } from '../primitives';

describe('enterprise primitives (Base UI wrappers)', () => {
  it('dropdown menu opens, arrow-keys, and selects', async () => {
    const onSelect = vi.fn();
    render(
      <DropdownMenu
        label="Actions"
        trigger={<button type="button">Actions</button>}
        groups={[{ label: 'Record', items: [
          { id: 'note', label: 'Add note', hint: 'N', onSelect },
          { id: 'task', label: 'Create task', onSelect: () => {} },
        ] }]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
    const item = await screen.findByRole('menuitem', { name: /Add note/ });
    fireEvent.keyDown(item, { key: 'ArrowDown' });
    fireEvent.click(item);
    expect(onSelect).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('menuitem', { name: /Add note/ })).toBeNull());
  });

  it('dialog semantics: labelled, close control dismisses', async () => {
    const onOpenChange = vi.fn();
    render(
      <StoneDialog open onOpenChange={onOpenChange} title="Assign owner" description="Pick a teammate">
        <input aria-label="Team member" />
      </StoneDialog>,
    );
    expect(screen.getByRole('dialog', { name: 'Assign owner' })).toBeTruthy();
    // Escape dismissal is verified with a real keyboard in the
    // Playwright screenshot run (jsdom does not deliver it to Base UI's
    // document listener); here we verify the close control path.
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(onOpenChange.mock.calls[0]?.[0]).toBe(false));
  });

  it('popover opens anchored content and closes on Escape', async () => {
    render(
      <AnchoredPopover title="Filter" trigger={<button type="button">Filter</button>}>
        <label><input type="checkbox" /> Needs reply</label>
      </AnchoredPopover>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    expect(await screen.findByText('Needs reply')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText('Needs reply')).toBeNull());
  });

  it('tooltip shows label + shortcut on focus', async () => {
    render(
      <TooltipGroup>
        <StoneTooltip trigger={<button type="button" aria-label="Call">Call</button>} label="Call contact" hint="R" />
      </TooltipGroup>,
    );
    fireEvent.focus(screen.getByRole('button', { name: 'Call' }));
    expect(await screen.findByText('Call contact')).toBeTruthy();
  });

  it('command palette filters and runs an action', async () => {
    const onSelect = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <CommandPalette
        open
        onOpenChange={onOpenChange}
        actions={[
          { id: 'reply', group: 'Inbox', label: 'Reply to conversation', onSelect },
          { id: 'event', group: 'Calendar', label: 'New booking', onSelect: () => {} },
        ]}
      />,
    );
    const input = screen.getByLabelText('Type a command or search…');
    fireEvent.change(input, { target: { value: 'reply' } });
    await waitFor(() => expect(screen.queryByText('New booking')).toBeNull());
    const item = screen.getByText('Reply to conversation');
    fireEvent.click(item);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
