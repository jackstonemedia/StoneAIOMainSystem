import { describe, it, expect } from 'vitest';
import { parseCalendarPalette, eventAccent, eventSurfaceStyle } from '../calendarStyle';

describe('calendar palette discipline', () => {
  it('defaults to single accent, accepts graphite/muted only', () => {
    expect(parseCalendarPalette(null)).toBe('accent');
    expect(parseCalendarPalette('rainbow')).toBe('accent');
    expect(parseCalendarPalette('graphite')).toBe('graphite');
    expect(parseCalendarPalette('muted')).toBe('muted');
  });
  it('accent palette: every category shares one accent (no rainbow)', () => {
    const hues = ['demo','meeting','video','calls','tasks','consultation'].map(t => eventAccent(t, 'accent'));
    expect(new Set(hues).size).toBe(1);
  });
  it('graphite palette: no hue', () => {
    expect(eventAccent('demo', 'graphite')).toBe('var(--text-muted)');
  });
  it('muted palette: distinct but slate-family hues', () => {
    const hues = ['demo','meeting','video','calls','tasks','consultation'].map(t => eventAccent(t, 'muted'));
    expect(new Set(hues).size).toBe(6);
  });
  it('status is semantic: tentative dashed, completed dimmed, selected ring', () => {
    expect(eventSurfaceStyle('demo', { palette: 'accent', status: 'tentative' }).border).toContain('dashed');
    expect(eventSurfaceStyle('demo', { palette: 'accent', status: 'completed' }).opacity).toBeLessThan(1);
    expect(eventSurfaceStyle('demo', { palette: 'accent', selected: true }).boxShadow).toContain('var(--accent-blue)');
    expect(eventSurfaceStyle('demo', { palette: 'accent' }).color).toBe('var(--text-main)');
  });
});
