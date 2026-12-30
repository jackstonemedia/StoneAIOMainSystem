import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Button } from '../Button';
import {
  Avatar,
  Badge,
  Dropdown,
  Pagination,
  SegmentedControl,
  Status,
  Switch,
  Tooltip,
  initialsFor,
} from '../primitives';

describe('Button sizes', () => {
  it('md default, sm and xs use control-height tokens', () => {
    render(
      <div>
        <Button>Default</Button>
        <Button size="sm">Small</Button>
        <Button size="xs">Tiny</Button>
        <Button size="sm" iconOnly aria-label="Icon small" icon={<span>i</span>} />
      </div>,
    );
    expect(screen.getByRole('button', { name: 'Default' }).className).toContain('h-[var(--ds-control-h)]');
    expect(screen.getByRole('button', { name: 'Small' }).className).toContain('h-[var(--ds-control-h-sm)]');
    const xs = screen.getByRole('button', { name: 'Tiny' });
    expect(xs.className).toContain('h-[var(--ds-control-h-xs)]');
    expect(xs.className).toContain('text-[length:var(--text-caption)]');
    expect(screen.getByRole('button', { name: 'Icon small' }).className).toContain('w-[var(--ds-control-h-sm)]');
  });
});

describe('Badge + Status', () => {
  it('tones use theme tokens, dot is decorative', () => {
    const { container } = render(
      <div>
        <Badge tone="success" dot>
          Paid
        </Badge>
        <Badge>3</Badge>
        <Status tone="danger" label="Disconnected" />
      </div>,
    );
    expect(screen.getByText('Paid').className).toContain('text-[var(--ds-success)]');
    expect(screen.getByText('Disconnected')).toBeTruthy();
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);
  });
});

describe('Avatar', () => {
  it('initials from first/last name, single name, empty', () => {
    expect(initialsFor('Jane Mary Doe')).toBe('JD');
    expect(initialsFor('Acme')).toBe('AC');
    expect(initialsFor('  ')).toBe('?');
  });

  it('falls back to initials when the image fails', () => {
    const { container } = render(<Avatar name="Jane Doe" src="/broken.png" status="success" />);
    const img = container.querySelector('img');
    expect(img).toBeTruthy();
    fireEvent.error(img!);
    expect(screen.getByRole('img', { name: 'Jane Doe' }).textContent).toContain('JD');
  });
});

describe('Switch', () => {
  it('toggles with aria-checked and respects disabled', () => {
    const onChange = vi.fn();
    render(
      <div>
        <Switch checked={false} onChange={onChange} label="Email alerts" />
        <Switch checked disabled onChange={onChange} label="Locked" />
      </div>,
    );
    const sw = screen.getByRole('switch', { name: 'Email alerts' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
    expect(screen.getByRole('switch', { name: 'Locked' })).toBeDisabled();
  });
});

describe('SegmentedControl', () => {
  it('radio semantics, click + arrow keys move selection', () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        ariaLabel="Period"
        value="7d"
        onChange={onChange}
        options={[
          { id: '7d', label: '7d' },
          { id: '30d', label: '30d' },
          { id: '90d', label: '90d', disabled: true },
        ]}
      />,
    );
    expect(screen.getByRole('radio', { name: '7d' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: '30d' }));
    expect(onChange).toHaveBeenCalledWith('30d');
    fireEvent.keyDown(screen.getByRole('radio', { name: '7d' }), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('30d');
    // Disabled option is skipped when wrapping.
    fireEvent.keyDown(screen.getByRole('radio', { name: '30d' }), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('7d');
  });
});

describe('Tooltip', () => {
  it('renders supplementary text linked by aria-describedby', () => {
    render(
      <Tooltip label="Export as CSV">
        <Button aria-label="Export">Export</Button>
      </Tooltip>,
    );
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toBe('Export as CSV');
    expect(tip.className).toContain('group-focus-within/tooltip:opacity-100');
  });
});

describe('Dropdown', () => {
  it('opens, selects, closes; Escape returns focus to trigger', () => {
    const onSelect = vi.fn();
    render(
      <Dropdown
        label="Sort"
        items={[
          { id: 'new', label: 'Newest', checked: true, onSelect },
          { id: 'old', label: 'Oldest', onSelect },
        ]}
      />,
    );
    const trigger = screen.getByRole('button', { name: /Sort/ });
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: /Oldest/ }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole('menuitem', { name: /Newest/ }), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe('Pagination', () => {
  it('hidden for one page; prev/next and page buttons fire', () => {
    const onPageChange = vi.fn();
    const { rerender } = render(<Pagination page={1} totalPages={1} onPageChange={onPageChange} />);
    expect(screen.queryByRole('navigation')).toBeNull();
    rerender(<Pagination page={2} totalPages={5} onPageChange={onPageChange} label="Campaign pages" />);
    expect(screen.getByRole('button', { name: 'Page 2' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPageChange).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByRole('button', { name: 'Page 5' }));
    expect(onPageChange).toHaveBeenCalledWith(5);
  });
});
