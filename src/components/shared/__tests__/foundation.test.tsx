import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { NewButton, Button } from '../Button';
import { SidebarRow, SectionHeader, ShellRow, ShellSectionLabel } from '../shell';
import { PhIcon, House, MagnifyingGlass, LUCIDE_TO_PHOSPHOR, iconForLucide } from '../icons';

describe('Macro-audit foundation primitives', () => {
  it('NewButton is the full-width pill create action, label defaults to New', () => {
    const onClick = vi.fn();
    render(<NewButton onClick={onClick} />);
    const btn = screen.getByRole('button', { name: /New/ });
    expect(btn.className).toContain('rounded-[var(--radius-pill)]');
    expect(btn.className).toContain('w-full');
    expect(btn.className).toContain('h-[var(--ds-control-h)]');
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('Button pill variant keeps the one neutral fill', () => {
    render(<Button pill>Create view</Button>);
    const btn = screen.getByRole('button', { name: 'Create view' });
    expect(btn.className).toContain('rounded-[var(--radius-pill)]');
    expect(btn.className).toContain('bg-[var(--ds-button-bg)]');
  });

  it('SidebarRow / SectionHeader are the shell row + header (aliases intact)', () => {
    expect(SidebarRow).toBe(ShellRow);
    expect(ShellSectionLabel).toBe(SectionHeader);
    render(
      <>
        <SectionHeader label="Library" action={<button type="button">Add</button>} />
        <SidebarRow label="Inbox" selected unread />
      </>,
    );
    expect(screen.getByText('Library')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Inbox/ }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByLabelText('Unread')).toBeTruthy();
  });

  it('Phosphor mapping covers the lucide names page lanes still use', () => {
    expect(iconForLucide('Search')).toBe(MagnifyingGlass);
    expect(iconForLucide('LayoutDashboard')).toBe(House);
    expect(LUCIDE_TO_PHOSPHOR.Settings).toBeTruthy();
    expect(LUCIDE_TO_PHOSPHOR.Zap).toBeTruthy();
    expect(iconForLucide('NoSuchIcon')).toBeUndefined();
    const { container } = render(<PhIcon icon={House} active />);
    expect(container.querySelector('svg')).toBeTruthy();
  });
});
