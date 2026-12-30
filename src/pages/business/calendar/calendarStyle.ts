import type React from 'react';

/**
 * Enterprise calendar event color discipline (2026-12-30).
 *
 * Before: every category hashed into the 10-hue tag palette, so a normal
 * week rendered as a rainbow of full-bleed tinted cards. Tags keep Jack's
 * vibrant palette untouched — calendar events are schedule density, not
 * labels, so they get ONE accent by default:
 *
 *  - `accent`   (default) single steel accent bar + neutral surface.
 *  - `graphite` no hue at all; hierarchy from fill/border/weight only.
 *  - `muted`    category hues kept but desaturated to slate-family tones
 *               at low alpha, for Jack to compare in screenshots.
 *
 * Status is semantic in every palette: tentative = dashed border,
 * completed = dimmed, selected = accent ring. Color never carries the
 * only signal — category and status are always also text.
 */
export type CalendarPalette = 'accent' | 'graphite' | 'muted';

export function parseCalendarPalette(value: string | null): CalendarPalette {
  return value === 'graphite' || value === 'muted' ? value : 'accent';
}

const MUTED_CATEGORY_HUES: Record<string, string> = {
  demo: '#5F7F9E',
  meeting: '#6E8199',
  video: '#587A7B',
  calls: '#7A8B5F',
  tasks: '#776E8F',
  consultation: '#9A7B5F',
};

export function eventAccent(type: string | undefined, palette: CalendarPalette): string {
  if (palette === 'graphite') return 'var(--text-muted)';
  if (palette === 'muted') return MUTED_CATEGORY_HUES[type || 'meeting'] || MUTED_CATEGORY_HUES.meeting;
  return 'var(--accent-blue)';
}

export interface EventStyleOptions {
  palette: CalendarPalette;
  status?: string;
  selected?: boolean;
}

export function eventSurfaceStyle(type: string | undefined, opts: EventStyleOptions): React.CSSProperties {
  const accent = eventAccent(type, opts.palette);
  const tentative = opts.status === 'tentative';
  const completed = opts.status === 'completed';
  return {
    backgroundColor:
      opts.palette === 'graphite'
        ? 'var(--surface-hover)'
        : `color-mix(in srgb, ${accent} 14%, var(--surface))`,
    color: 'var(--text-main)',
    border: `1px ${tentative ? 'dashed' : 'solid'} color-mix(in srgb, ${accent} 38%, var(--border))`,
    borderLeft: `3px solid ${accent}`,
    opacity: completed ? 0.62 : 1,
    boxShadow: opts.selected ? `0 0 0 2px var(--bg), 0 0 0 4px ${accent}` : undefined,
  };
}

export function eventDotStyle(type: string | undefined, palette: CalendarPalette): React.CSSProperties {
  return { backgroundColor: eventAccent(type, palette) };
}
