import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Button } from '../Button';
import { Menu } from '../Menu';
import { PageFrame } from '../PageFrame';
import { DataTable } from '../DataTable';
import { EmptyState, Tag } from '../panels';

// jsdom has no ResizeObserver; PageFrame guards for it, and the narrow
// behavior is exercised here with a controllable stub.
class ResizeObserverStub {
  static width = 1440;
  constructor(private cb: (entries: { contentRect: { width: number } }[]) => void) {}
  observe() {
    this.cb([{ contentRect: { width: ResizeObserverStub.width } }]);
  }
  disconnect() {}
}

describe('shared Button', () => {
  it('renders variants and fires clicks', () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" onClick={onClick}>
        Add Contact
      </Button>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add Contact' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('loading disables the button', () => {
    render(
      <Button loading onClick={() => {}}>
        Saving
      </Button>,
    );
    expect(screen.getByRole('button', { name: /Saving/ })).toBeDisabled();
  });
});

describe('shared Menu', () => {
  it('shows groups in order, drops empty groups, checks the active item', () => {
    const onSelect = vi.fn();
    render(
      <Menu
        groups={[
          { label: 'View', items: [] },
          {
            label: 'Filter and sort',
            items: [{ id: 'f', label: 'Advanced filters', onSelect }],
          },
          {
            label: 'Data',
            items: [{ id: 'i', label: 'Import', checked: true, onSelect: () => {} }],
          },
          { label: 'Setup', items: [{ id: 'm', label: 'Manage fields', onSelect: () => {} }] },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Menu/ }));
    const menu = screen.getByRole('menu');
    expect(menu.textContent).not.toContain('View');
    const order = ['Filter and sort', 'Data', 'Setup'].map((g) => menu.textContent!.indexOf(g));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    fireEvent.click(screen.getByRole('menuitem', { name: /Advanced filters/ }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('PageFrame', () => {
  const frame = (
    <PageFrame
      tabs={[
        { id: 'all', label: 'All contacts' },
        { id: 'vip', label: 'VIP' },
      ]}
      activeTab="all"
      onTabChange={() => {}}
      count="12 contacts"
      totals="$4,200 pipeline"
      menuGroups={[{ label: 'Data', items: [{ id: 'i', label: 'Import', onSelect: () => {} }] }]}
    >
      <div>content</div>
    </PageFrame>
  );

  it('wide: tabs + count + totals in the top bar', () => {
    ResizeObserverStub.width = 1440;
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    render(frame);
    expect(screen.getByRole('tab', { name: 'All contacts' })).toBeTruthy();
    expect(screen.getByText(/12 contacts/)).toBeTruthy();
    expect(screen.getByText(/\$4,200 pipeline/)).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('narrow: tabs move into the Menu under View', () => {
    ResizeObserverStub.width = 390;
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    render(frame);
    expect(screen.queryByRole('tab', { name: 'VIP' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Menu/ }));
    const menu = screen.getByRole('menu');
    expect(menu.textContent).toContain('View');
    expect(menu.textContent!.indexOf('View')).toBeLessThan(menu.textContent!.indexOf('Data'));
    expect(screen.getByRole('menuitem', { name: /VIP/ })).toBeTruthy();
    vi.unstubAllGlobals();
  });
});

describe('DataTable', () => {
  it('select-all state and row toggling', () => {
    const onToggleAll = vi.fn();
    const onToggleRow = vi.fn();
    render(
      <DataTable
        ariaLabel="Contacts"
        rows={[{ id: '1', name: 'Jane' }]}
        rowKey={(r) => r.id}
        columns={[{ key: 'name', label: 'Name', render: (r) => r.name }]}
        selectedIds={new Set(['1'])}
        onToggleRow={onToggleRow}
        onToggleAll={onToggleAll}
        selectAllState="some"
      />,
    );
    const all = screen.getByRole('checkbox', { name: 'Select all matching' });
    expect(all.getAttribute('aria-checked')).toBe('mixed');
    fireEvent.click(all);
    expect(onToggleAll).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select row' }));
    expect(onToggleRow).toHaveBeenCalledWith('1');
  });
});

describe('EmptyState + Tag', () => {
  it('minimal empty state with one action', () => {
    render(<EmptyState title="No contacts" action={<Button variant="primary">Add Contact</Button>} />);
    expect(screen.getByText('No contacts')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add Contact' })).toBeTruthy();
  });

  it('tag remove fires without selecting', () => {
    const onRemove = vi.fn();
    render(
      <Tag onRemove={onRemove} removeLabel="Remove tag VIP">
        VIP
      </Tag>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag VIP' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});
