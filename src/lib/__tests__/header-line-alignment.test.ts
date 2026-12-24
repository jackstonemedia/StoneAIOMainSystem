import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// Jack 2026-12-23: the line under the Stone AIO sidebar header must line
// up seamlessly with the PageFrame top bar divider. Both use the one
// --ds-topbar-h height token and the same --border divider color.
describe('sidebar header / top bar line alignment', () => {
  const sidebar = readFileSync('src/components/layout/Sidebar.tsx', 'utf8');
  const frame = readFileSync('src/components/shared/PageFrame.tsx', 'utf8');
  const shell = readFileSync('src/components/layout/AppShell.tsx', 'utf8');

  it('sidebar header and top bar share height token + divider color', () => {
    expect(sidebar).toContain('h-[var(--ds-topbar-h)] border-b border-[var(--border)]');
    expect(sidebar).not.toContain('h-[57px]');
    expect(frame).toContain('h-[var(--ds-topbar-h)]');
    expect(frame).toContain('border-b border-[var(--border)]');
  });

  it('phone header uses the same token', () => {
    expect(shell).toContain('h-[var(--ds-topbar-h)]');
    expect(shell).toContain('pt-[var(--ds-topbar-h)]');
    expect(shell).not.toContain('h-[52px]');
  });
});
