import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { McDialog, McMenu, TabPill, TreeSection } from '../../../../components/shared/macroUi';

describe('Conversations Macro-standard primitives', () => {
  it('tab pill renders Messages/Attachments/Calls/Participants and switches', () => {
    const onChange = vi.fn();
    render(
      <TabPill
        ariaLabel="Conversation tabs"
        value="messages"
        onChange={onChange}
        tabs={[
          { id: 'messages', label: 'Messages' },
          { id: 'attachments', label: 'Attachments' },
          { id: 'calls', label: 'Calls' },
          { id: 'participants', label: 'Participants' },
        ]}
      />,
    );
    expect(screen.getByRole('tab', { name: 'Messages' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Participants' }));
    expect(onChange).toHaveBeenCalledWith('participants');
  });

  it('tree section sliders menu exposes section options', () => {
    const add = vi.fn();
    render(
      <TreeSection
        label="Stone AIO channels"
        collapsed={false}
        onToggle={vi.fn()}
        options={[{ id: 'add', label: 'New channel', onSelect: add }]}
        onDragStartSection={vi.fn()}
        onDropSection={vi.fn()}
      >
        <p>row</p>
      </TreeSection>,
    );
    fireEvent.click(screen.getByLabelText('Stone AIO channels options'));
    fireEvent.click(screen.getByRole('menuitem', { name: /New channel/ }));
    expect(add).toHaveBeenCalled();
  });

  it('menu shows shortcuts and honest hints', () => {
    render(
      <McMenu
        open
        onClose={vi.fn()}
        items={[
          { id: 'fav', label: 'Unfavorite', shortcut: 'Alt + F' },
          { id: 'mute', label: 'Mute notifications', hint: 'Not built yet' },
        ]}
      />,
    );
    expect(screen.getByText('Alt + F')).toBeInTheDocument();
    expect(screen.getByText('Not built yet')).toBeInTheDocument();
  });

  it('wide dialog closes from its X', () => {
    const onClose = vi.fn();
    render(
      <McDialog wide title="Create a channel" onClose={onClose}>
        <p>Step 1 of 3</p>
      </McDialog>,
    );
    expect(screen.getByText('Step 1 of 3')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalled();
  });
});
