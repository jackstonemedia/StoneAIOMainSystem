import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Button } from '../Button';
import { Menu } from '../Menu';
import { PageFrame } from '../PageFrame';
import { DataTable } from '../DataTable';
import { Avatar, EmptyState, Tag } from '../panels';
import { ErrorState } from '../feedback';

// The real launcher mounts AssistantPanel (API on open); stub it to prove
// PageFrame puts the portable AI button in the left slot with context.
vi.mock('../../assistant/AssistantLauncher', () => ({
  AssistantLauncher: (props: any) => (
    <button type="button" data-surface={props.surface} data-variant={props.variant}>
      {props.label ?? 'Ask Stone AI'}
    </button>
  ),
}));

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

  it('all variants share one solid borderless fill (Jack: no outline, no different color)', () => {
    const { container } = render(
      <div>
        <Button variant="primary">Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="quiet">Quiet</Button>
        <Button variant="danger">Danger</Button>
      </div>,
    );
    const classes = [...container.querySelectorAll('button')].map((b) => b.className);
    for (const cls of classes) {
      expect(cls).toContain('bg-[var(--ds-button-bg)]');
      expect(cls).toContain('text-[var(--ds-button-text)]');
      expect(cls).toContain('border-transparent');
      expect(cls).not.toContain('border-[var(--border)]');
      expect(cls).toContain('hover:bg-[var(--ds-button-hover)]');
      expect(cls).not.toContain('--btn-bg');
      expect(cls).not.toContain('--ds-danger');
      expect(cls).toContain('text-[length:var(--text-body)]');
    }
    // Hierarchy is weight only.
    expect(classes[0]).toContain('font-semibold');
    expect(classes[1]).toContain('font-medium');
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
        { id: 'overview', label: 'Overview' },
        { id: 'activity', label: 'Activity' },
      ]}
      activeTab="overview"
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
    expect(screen.getByRole('tab', { name: 'Overview' })).toBeTruthy();
    expect(screen.getByText(/12 contacts/)).toBeTruthy();
    expect(screen.getByText(/\$4,200 pipeline/)).toBeTruthy();
    // Frame standard: top bar = sidebar color, backdrop unchanged (--bg),
    // subtle divider line under the top bar (Jack correction 6).
    const topbar = document.querySelector('.bg-\\[var\\(--sidebar-bg\\)\\]');
    expect(topbar).toBeTruthy();
    expect(topbar?.className).toContain('border-b');
    expect(topbar?.className).toContain('border-[var(--border)]');
    expect(document.querySelector('.bg-\\[var\\(--bg\\)\\]')).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('narrow: tabs move into the Menu under View', () => {
    ResizeObserverStub.width = 390;
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    render(frame);
    expect(screen.queryByRole('tab', { name: 'Activity' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Menu/ }));
    const menu = screen.getByRole('menu');
    expect(menu.textContent).toContain('View');
    expect(menu.textContent!.indexOf('View')).toBeLessThan(menu.textContent!.indexOf('Data'));
    expect(screen.getByRole('menuitem', { name: /Activity/ })).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('AI-button standard: Ask Stone AI left, count beside it, no title', () => {
    ResizeObserverStub.width = 1440;
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    render(
      <PageFrame
        assistant={{ surface: 'crm' }}
        title="Contacts"
        count="128 contacts"
        menuGroups={[{ label: 'Data', items: [{ id: 'i', label: 'Import', onSelect: () => {} }] }]}
      >
        <div>content</div>
      </PageFrame>,
    );
    const ai = screen.getByRole('button', { name: 'Ask Stone AI' });
    expect(ai.getAttribute('data-surface')).toBe('crm');
    expect(ai.getAttribute('data-variant')).toBe('frame');
    expect(screen.queryByRole('heading', { name: 'Contacts' })).toBeNull();
    expect(screen.getByText(/128 contacts/)).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('title-only page: title + count, no tabs, no View group in Menu', () => {
    ResizeObserverStub.width = 390;
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    render(
      <PageFrame
        title="Contacts"
        count="128 contacts"
        menuGroups={[
          { label: 'Filter and sort', items: [{ id: 'f', label: 'Advanced filters', onSelect: () => {} }] },
          { label: 'Data', items: [{ id: 'i', label: 'Import', onSelect: () => {} }] },
          { label: 'Setup', items: [{ id: 'm', label: 'Manage fields', onSelect: () => {} }] },
        ]}
      >
        <div>content</div>
      </PageFrame>,
    );
    expect(screen.getByRole('heading', { name: 'Contacts' })).toBeTruthy();
    expect(screen.getByText(/128 contacts/)).toBeTruthy();
    // AI robot button removed for now (Jack correction 7): no launcher
    // unless a page explicitly passes `assistant`.
    expect(screen.queryByRole('button', { name: 'Ask Stone AI' })).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Menu/ }));
    const menu = screen.getByRole('menu');
    expect(menu.textContent).not.toContain('View');
    expect(menu.textContent).toContain('Filter and sort');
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
    // Header strip = top bar/sidebar color (Jack correction 5).
    const thead = document.querySelector('thead');
    expect(thead?.className).toContain('bg-[var(--sidebar-bg)]');
    expect(thead?.className).not.toContain('bg-[var(--surface)]');
    // No line under the column headers (Jack correction 9): the
    // strip/backdrop color difference separates it from the rows.
    expect(thead?.className).not.toContain('shadow-');
    expect(thead?.className).not.toContain('border-b');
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

  it('tag is a truly see-through vibrant highlight with matching colored text, deterministic per name; selected stronger', () => {
    const { container } = render(
      <div>
        <Tag>VIP</Tag>
        <Tag>vip</Tag>
        <Tag selected onClick={() => {}}>Lead</Tag>
      </div>,
    );
    const [plain, sameName, selected] = [...container.querySelectorAll('span')].filter((el) =>
      el.className.includes('rounded-full'),
    );
    const palette = ['#D95D43', '#D94F7A', '#A8740E', '#2E9163', '#4A7CC9', '#8574BA', '#5B7A99', '#64829E', '#587A9B', '#6E8199'];
    expect(palette).toContain(plain.getAttribute('data-tag-color'));
    expect(sameName.getAttribute('data-tag-color')).toBe(plain.getAttribute('data-tag-color'));
    expect(plain.getAttribute('style')).toContain('color-mix');
    expect(plain.getAttribute('style')).toContain('var(--ds-tag-alpha)');
    expect(plain.className).toContain('border-transparent');
    // Colored text carries the vibrancy while the fill stays transparent.
    expect(plain.getAttribute('style')).toContain('var(--ds-tag-text-pct)');
    expect(plain.getAttribute('style')).toContain('var(--ds-tag-text-base)');
    expect(selected.getAttribute('style')).toContain('var(--ds-tag-alpha-selected)');
    expect(selected.className).toContain('font-semibold');
    expect(screen.getByRole('button', { name: 'Lead' }).getAttribute('aria-pressed')).toBe('true');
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


describe('ErrorState (enterprise proof)', () => {
  it('is an alert with a working retry — never an empty list in disguise', () => {
    const onRetry = vi.fn();
    render(
      <ErrorState
        title="Contacts could not load"
        description="This is a load failure, not an empty list."
        onRetry={onRetry}
      />,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Contacts could not load')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('DataTable keyboard rows (enterprise proof)', () => {
  const rows = [
    { id: '1', name: 'Marisol Vega' },
    { id: '2', name: 'Daniel Osei' },
    { id: '3', name: 'Priya Ramanathan' },
  ];
  const renderTable = (onRowClick = vi.fn()) => {
    render(
      <DataTable
        ariaLabel="Contacts"
        rows={rows}
        rowKey={(r) => r.id}
        columns={[{ key: 'name', label: 'Name', render: (r) => r.name }]}
        selectedIds={new Set(['2'])}
        onToggleRow={() => {}}
        onRowClick={onRowClick}
      />,
    );
    return onRowClick;
  };

  it('rows are focusable, arrows move focus in displayed order, Enter opens', () => {
    const onRowClick = renderTable();
    const trs = [...document.querySelectorAll<HTMLTableRowElement>('tbody tr')];
    expect(trs.map((tr) => tr.tabIndex)).toEqual([0, 0, 0]);
    expect(trs[1].getAttribute('aria-selected')).toBe('true');
    trs[0].focus();
    fireEvent.keyDown(trs[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(trs[1]);
    fireEvent.keyDown(trs[1], { key: 'End' });
    expect(document.activeElement).toBe(trs[2]);
    fireEvent.keyDown(trs[2], { key: 'Home' });
    expect(document.activeElement).toBe(trs[0]);
    fireEvent.keyDown(trs[0], { key: 'Enter' });
    expect(onRowClick).toHaveBeenCalledWith(rows[0]);
  });

  it('keys inside a cell control belong to the control, not the row', () => {
    const onRowClick = renderTable();
    const checkbox = screen.getAllByRole('checkbox', { name: 'Select row' })[0];
    fireEvent.keyDown(checkbox, { key: 'Enter' });
    fireEvent.keyDown(checkbox, { key: 'ArrowDown' });
    expect(onRowClick).not.toHaveBeenCalled();
  });
});

describe('Avatar (enterprise proof)', () => {
  it('initials disc without a photo, real photo when one exists', () => {
    const { container, rerender } = render(<Avatar label="Marisol Vega" size={30} />);
    expect(container.textContent).toContain('MV');
    rerender(<Avatar label="Marisol Vega" avatarUrl="https://example.com/m.jpg" size={30} />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://example.com/m.jpg');
  });
});
