import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ShellRow, ComposerShell, PageSkeleton, ShortcutsDialog } from '../shell';
import { Menu } from '../Menu';
import { goShortcutFor, isTypingTarget } from '../../../lib/shortcuts';
import { paletteItemsForPath } from '../../ui/CommandPalette';

describe('Phase 1 shell primitives', () => {
  it('ShellRow shows label, secondary, unread, hint; selected is current page', () => {
    const onClick = vi.fn();
    render(<ShellRow label="Inbox" secondary="3 waiting" hint="G I" unread selected onClick={onClick} />);
    const row = screen.getByRole('button', { name: /Inbox/ });
    expect(row.getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('3 waiting')).toBeTruthy();
    expect(screen.getByText('G I')).toBeTruthy();
    expect(screen.getByLabelText('Unread')).toBeTruthy();
    fireEvent.click(row);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('ComposerShell + PageSkeleton render (never blank)', () => {
    render(
      <>
        <ComposerShell><span>Write a reply</span></ComposerShell>
        <PageSkeleton rows={3} />
      </>,
    );
    expect(screen.getByText('Write a reply')).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
  });

  it('ShortcutsDialog lists CmdK, ?, and G-then-key routes', () => {
    render(<ShortcutsDialog open onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
    expect(screen.getByText('Command palette')).toBeTruthy();
    expect(screen.getByText('G D')).toBeTruthy();
    expect(screen.getByText('Settings')).toBeTruthy();
  });

  it('Menu: arrows move, Enter selects, Esc closes, check + hint shown', () => {
    const onSelect = vi.fn();
    render(
      <Menu groups={[{ label: 'View', items: [
        { id: 'a', label: 'All', checked: true, hint: 'G A', onSelect },
        { id: 'b', label: 'Mine', onSelect },
      ] }]} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Menu/ }));
    expect(screen.getByText('G A')).toBeTruthy();
    const all = screen.getByRole('menuitem', { name: /All/ });
    expect(all.getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(all, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toContain('Mine');
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    // Enter on a focused button fires click in browsers; jsdom needs it explicit.
    fireEvent.click(document.activeElement!);
    expect(onSelect).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Menu/ }));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('shortcuts + context-first palette', () => {
  it('G-then-key map resolves and typing targets are excluded', () => {
    expect(goShortcutFor('d')?.path).toBe('/dashboard');
    expect(goShortcutFor('I')?.path).toBe('/conversations');
    expect(goShortcutFor('z')).toBeUndefined();
    const input = document.createElement('input');
    expect(isTypingTarget(input)).toBe(true);
    expect(isTypingTarget(document.body)).toBe(false);
  });

  it('palette puts this-page actions first, excludes current nav', () => {
    const contacts = paletteItemsForPath('/crm/contacts');
    expect(contacts[0].group).toBe('For this page');
    expect(contacts[0].label).toBe('Create new Contact');
    expect(contacts.some((i) => i.label === 'Go to Contacts')).toBe(false);
    const jobs = paletteItemsForPath('/sales/jobs');
    expect(jobs.slice(0, 3).map((i) => i.label)).toEqual([
      'Create new Job', 'Create new Invoice', 'Create new Estimate',
    ]);
    const dash = paletteItemsForPath('/dashboard');
    expect(dash[0].label).toBe('Create new Contact');
    expect(dash.some((i) => i.label === 'Go to Dashboard')).toBe(false);
    // No duplicates.
    expect(new Set(contacts.map((i) => i.label)).size).toBe(contacts.length);
  });
});
