import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const FRAME_PAGES = [
  'src/pages/business/calendar/CalendarSchedulePage.tsx',
  'src/pages/Workflows.tsx',
  'src/pages/automations/AutomationsTables.tsx',
  'src/pages/automations/AutomationsTableDetail.tsx',
  'src/pages/automations/AutomationsReleases.tsx',
];

const LAYOUTS = [
  'src/pages/business/calendar/CalendarLayout.tsx',
  'src/pages/automations/AutomationsLayout.tsx',
];

describe('Calendar + Workflows on the Contacts standard', () => {
  it('every migrated page renders PageFrame with no AI button and no legacy header portal', () => {
    for (const page of FRAME_PAGES) {
      const src = readFileSync(join(process.cwd(), page), 'utf8');
      expect(src, page).toContain('<PageFrame');
      expect(src, page).not.toContain('HeaderPortal');
      expect(src, page).not.toContain('AssistantLauncher');
      expect(src, page).not.toMatch(/assistant=\{/);
    }
  });

  it('layouts are plain outlets — no AI bot, bell, or command-search bar', () => {
    for (const layout of LAYOUTS) {
      const src = readFileSync(join(process.cwd(), layout), 'utf8');
      expect(src, layout).toContain('<Outlet />');
      expect(src, layout).not.toContain('Bot');
      expect(src, layout).not.toContain('Bell');
      expect(src, layout).not.toContain('crm-header-actions');
    }
  });

  it('calendar event color is one enterprise accent, not the rainbow tag palette (2026-12-30 supersedes tag-palette rule for events; tags unchanged)', () => {
    const src = readFileSync(
      join(process.cwd(), 'src/pages/business/calendar/CalendarSchedulePage.tsx'),
      'utf8',
    );
    expect(src).toContain('eventSurfaceStyle');
    expect(src).not.toContain('tagColorFor');
    expect(src).not.toMatch(/bg-(emerald|blue|purple|amber|pink|zinc)-500/);
    // True in-page sections only: the five calendar views are frame tabs.
    expect(src).toContain("activeTab={view}");
  });

  it('workflow builder chrome is the shared bar; drag/connect/run history preserved', () => {
    const src = readFileSync(
      join(process.cwd(), 'src/pages/automations/WorkflowBuilder.tsx'),
      'utf8',
    );
    expect(src).toContain('h-[var(--ds-topbar-h)]');
    expect(src).toContain('bg-[var(--sidebar-bg)]');
    expect(src).not.toContain('Native Engine');
    expect(src).toContain('onDrop={onDrop}');
    expect(src).toContain('onConnect={onConnect}');
    expect(src).toContain('<RunLogPanel');
  });

  it('lists use infinite scroll, not pagination', () => {
    for (const page of FRAME_PAGES) {
      const src = readFileSync(join(process.cwd(), page), 'utf8');
      expect(src, page).not.toContain('totalPages > 1 &&');
      expect(src, page).not.toContain('>Previous</button>');
    }
    const detail = readFileSync(
      join(process.cwd(), 'src/pages/automations/AutomationsTableDetail.tsx'),
      'utf8',
    );
    expect(detail).toContain('IntersectionObserver');
  });
});
