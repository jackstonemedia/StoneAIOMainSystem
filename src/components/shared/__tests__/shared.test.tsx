import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Button } from '../Button';
import { Menu } from '../Menu';
import { PageFrame } from '../PageFrame';
import { DataTable } from '../DataTable';
import { EmptyState, Tag } from '../panels';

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

  it('every variant same neutral solid fill, no one-button-different-color (Jack 2026-12-23, restored 2026-12-30)', () => {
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
      expect(cls).toContain('hover:bg-[var(--ds-button-hover)]');
    }
    for (const cls of classes) {
      expect(cls).toContain('border-transparent');
      expect(cls).not.toContain('border-[var(--border)]');
      expect(cls).not.toContain('--btn-bg');
      expect(cls).not.toContain('--ds-danger');
      expect(cls).toContain('text-row');
      expect(cls).toContain('duration-100');
    }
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
    // Frame standard (Jack 2026-12-30): Macro top bar = app background
    // (--topbar-bg), hairline divider under it; sidebar stays darker.
    const topbar = document.querySelector('.bg-\\[var\\(--topbar-bg\\)\\]');
    expect(topbar).toBeTruthy();
    expect(topbar?.className).toContain('border-b');
    expect(topbar?.className).toContain('border-[var(--border)]');
    expect(document.querySelector('.bg-\\[var\\(--bg\\)\\]')).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('legacy header (headerVariant/legacyHeader): 52px sidebar-color bar for hybrid-restore pages', () => {
    ResizeObserverStub.width = 1440;
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    render(
      <PageFrame headerVariant="legacy" legacyHeader title="Contacts" count="12 contacts">
        <div>content</div>
      </PageFrame>,
    );
    const topbar = document.querySelector('.bg-\\[var\\(--sidebar-bg\\)\\]');
    expect(topbar).toBeTruthy();
    expect(topbar?.className).toContain('h-[52px]');
    expect(document.querySelector('.bg-\\[var\\(--topbar-bg\\)\\]')).toBeNull();
    expect(screen.getByText(/12 contacts/)).toBeTruthy();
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
    // Header strip = top bar color (Jack correction 5; rollout: --ds-app #121212, same as PageFrame).
    const thead = document.querySelector('thead');
    expect(thead?.className).toContain('bg-[var(--ds-app)]');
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

  it('fixedLayout pins column widths so infinite-scroll pages cannot move fields; default stays auto', () => {
    const cols = [
      { key: 'name', label: 'Name', width: '60%', render: (r: any) => r.name },
      { key: 'email', label: 'Email', width: '40%', hideBelow: 'md' as const, render: (r: any) => r.email },
    ];
    const { rerender } = render(
      <DataTable ariaLabel="Contacts" fixedLayout rows={[{ id: '1', name: 'Jane', email: 'j@x.co' }]} rowKey={(r) => r.id} columns={cols} />,
    );
    expect(document.querySelector('table')?.className).toContain('table-fixed');
    const colEls = [...document.querySelectorAll('colgroup col')];
    expect(colEls.map((c) => (c as HTMLElement).style.width)).toEqual(['60%', '40%']);
    expect(colEls[1].className).toContain('md:table-column');
    rerender(
      <DataTable ariaLabel="Contacts" rows={[{ id: '1', name: 'Jane', email: 'j@x.co' }]} rowKey={(r) => r.id} columns={cols} />,
    );
    expect(document.querySelector('table')?.className).not.toContain('table-fixed');
    expect(document.querySelector('colgroup')).toBeNull();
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

describe('CRM menus + saved tag colors (2027-01-01)', () => {
  it('saved color from provider is reused by every Tag pill; sentinel stays derived', async () => {
    const { TagColorsProvider } = await import('../panels');
    const { container } = render(
      <TagColorsProvider colors={{ vip: '#2E9163' }}>
        <div>
          <Tag>VIP</Tag>
          <Tag>vip</Tag>
          <Tag>Other</Tag>
        </div>
      </TagColorsProvider>,
    );
    const pills = [...container.querySelectorAll('span[data-tag-color]')];
    expect(pills[0].getAttribute('data-tag-color')).toBe('#2E9163');
    expect(pills[1].getAttribute('data-tag-color')).toBe('#2E9163');
    expect(pills[2].getAttribute('data-tag-color')).not.toBe('#2E9163');
  });

  it('Menu opens, arrow keys move, Escape closes', async () => {
    const { Menu } = await import('../Menu');
    render(<Menu groups={[{ label: 'View', items: [
      { id: 'a', label: 'Alpha', onSelect: () => {} },
      { id: 'b', label: 'Beta', onSelect: () => {} },
    ] }]} />);
    fireEvent.click(screen.getByRole('button', { name: /Menu/ }));
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(2);
    items[0].focus();
    fireEvent.keyDown(items[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1], { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Popover opens, item selects, outside click and Escape close', async () => {
    const { Popover, PopoverItem } = await import('../Menu');
    const onSelect = vi.fn();
    render(
      <Popover label="Actions" trigger={({ toggle }) => <button onClick={toggle}>Open actions</button>}>
        {(close) => <PopoverItem onSelect={() => { onSelect(); close(); }}>Do it</PopoverItem>}
      </Popover>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Do it' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open actions' }));
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('TagColorPicker is a named radio group', async () => {
    const { TagColorPicker } = await import('../panels');
    const onChange = vi.fn();
    render(<TagColorPicker value="#D95D43" onChange={onChange} />);
    expect(screen.getByRole('radio', { name: 'Coral' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Mint' }));
    expect(onChange).toHaveBeenCalledWith('#2E9163');
  });

  it('EditableTag opens the simple color picker inline, no management page', async () => {
    const { EditableTag } = await import('../panels');
    const onColorChange = vi.fn();
    render(<EditableTag name="VIP" onColorChange={onColorChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'VIP' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Mint' }));
    expect(onColorChange).toHaveBeenCalledWith('#2E9163');
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });
});
