import { describe, expect, it } from 'vitest';
import {
  commandMatches, dateGroupLabel, extractLibrary, parseSavedViews,
  parseStringSet, smsSegments, toggleStarred,
} from '../macroInboxModel';

describe('smsSegments (Texts preview math — nothing sends)', () => {
  it('empty body is zero segments', () => {
    expect(smsSegments('')).toMatchObject({ segments: 0, encoding: 'GSM-7' });
  });
  it('160 GSM-7 chars fit one segment, 161 needs two at 153 each', () => {
    expect(smsSegments('a'.repeat(160))).toMatchObject({ segments: 1, perSegment: 160, remainingInSegment: 0 });
    expect(smsSegments('a'.repeat(161))).toMatchObject({ segments: 2, perSegment: 153, remainingInSegment: 145 });
    expect(smsSegments('a'.repeat(307))).toMatchObject({ segments: 3 });
  });
  it('extension characters cost two septets', () => {
    expect(smsSegments('€'.repeat(80))).toMatchObject({ segments: 1, remainingInSegment: 0 });
    expect(smsSegments('€'.repeat(81))).toMatchObject({ segments: 2 });
  });
  it('non-GSM forces UCS-2 at 70/67', () => {
    expect(smsSegments('👍')).toMatchObject({ encoding: 'UCS-2', segments: 1, perSegment: 70 });
    expect(smsSegments('あ'.repeat(71))).toMatchObject({ encoding: 'UCS-2', segments: 2, perSegment: 67 });
  });
});

describe('date groups for 42px rows', () => {
  const now = new Date('2026-12-30T15:00:00');
  it('groups today/yesterday/week/month/earlier', () => {
    expect(dateGroupLabel('2026-12-30T09:00:00', now)).toBe('Today');
    expect(dateGroupLabel('2026-12-29T09:00:00', now)).toBe('Yesterday');
    expect(dateGroupLabel('2026-12-26T09:00:00', now)).toBe('This week');
    expect(dateGroupLabel('2026-12-10T09:00:00', now)).toBe('This month');
    expect(dateGroupLabel('2026-10-01T09:00:00', now)).toBe('Earlier');
    expect(dateGroupLabel(null, now)).toBe('Earlier');
  });
});

describe('device-local starred + saved views parsing', () => {
  it('toggles without mutating the original set', () => {
    const before = new Set(['legacy:1']);
    const after = toggleStarred(before, 'live:2');
    expect([...after].sort()).toEqual(['legacy:1', 'live:2']);
    expect([...toggleStarred(after, 'legacy:1')]).toEqual(['live:2']);
    expect([...before]).toEqual(['legacy:1']);
  });
  it('parses stored sets and views defensively', () => {
    expect([...parseStringSet('["a", 3, "b"]')]).toEqual(['a', 'b']);
    expect(parseStringSet('not json').size).toBe(0);
    const views = parseSavedViews(JSON.stringify([
      { id: 'v1', name: 'Mine', folder: 'inbox', view: 'mine', channel: 'email', search: 'roof' },
      { id: 2, name: 'bad' },
      { id: 'v2', name: 'Odd', folder: 'inbox', view: 'all', channel: 'pigeon' },
    ]));
    expect(views).toHaveLength(2);
    expect(views[0]).toMatchObject({ name: 'Mine', channel: 'email', search: 'roof' });
    expect(views[1]).toMatchObject({ channel: 'all', search: '' });
  });
});

describe('library extraction from real message bodies', () => {
  it('splits links, images and file attachments, deduped', () => {
    const items = extractLibrary([
      'See https://example.com/quote and https://example.com/quote.',
      'Photo: https://cdn.example.com/roof.jpg?x=1 Invoice https://example.com/inv.pdf',
    ]);
    expect(items.links).toEqual(['https://example.com/quote']);
    expect(items.images).toEqual(['https://cdn.example.com/roof.jpg?x=1']);
    expect(items.attachments).toEqual(['https://example.com/inv.pdf']);
  });
});

describe('command palette filter', () => {
  it('matches every query word against group + label', () => {
    expect(commandMatches('Draft reply with AI', 'AI', 'ai draft')).toBe(true);
    expect(commandMatches('Snooze until tomorrow', 'Triage', 'snooze tom')).toBe(true);
    expect(commandMatches('Snooze until tomorrow', 'Triage', 'archive')).toBe(false);
    expect(commandMatches('Anything', 'Go to', '')).toBe(true);
  });
});
