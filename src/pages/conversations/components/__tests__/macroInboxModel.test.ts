import { describe, expect, it } from 'vitest';
import {
  classifyThread, commandMatches, dateGroupLabel, extractLibrary, inFolder,
  inSegment, matchesSavedView, parseSavedViews, parseStringSet, rowDateLabel,
  smsSegments, toggleStarred, type ClassifiableThread,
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

describe('date groups (Jack screenshots)', () => {
  const now = new Date('2026-12-30T15:00:00');
  it('groups today/yesterday/last-7/earlier-this-month/last-month/older', () => {
    expect(dateGroupLabel('2026-12-30T09:00:00', now)).toBe('Today');
    expect(dateGroupLabel('2026-12-29T09:00:00', now)).toBe('Yesterday');
    expect(dateGroupLabel('2026-12-24T09:00:00', now)).toBe('Last 7 days');
    expect(dateGroupLabel('2026-12-10T09:00:00', now)).toBe('Earlier this month');
    expect(dateGroupLabel('2026-11-22T09:00:00', now)).toBe('Last month');
    expect(dateGroupLabel('2026-10-01T09:00:00', now)).toBe('Older');
    expect(dateGroupLabel(null, now)).toBe('Older');
  });
  it('row dates: time today, Dec 29 this year, 7/23/25 before', () => {
    expect(rowDateLabel('2026-12-30T18:19:00', now)).toMatch(/6:19/);
    expect(rowDateLabel('2026-12-29T09:00:00', now)).toBe('Dec 29');
    expect(rowDateLabel('2025-07-23T09:00:00', now)).toBe('7/23/25');
    expect(rowDateLabel(null, now)).toBe('');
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

describe('Focus / Signal / Noise + folders + saved views', () => {
  const base: ClassifiableThread & { source: string; id: string } = {
    source: 'legacy', id: '1', unreadCount: 0, waitingSince: null,
    contactId: null, assignedUserId: null, status: 'open',
    subject: 'Quote follow-up', preview: 'Hi there', contactLabel: 'Pat Lee',
    contactEmail: 'pat@example.com', channel: 'email', tags: ['Roofing'],
  };
  it('classifies by the stated rule, Signal includes Focus', () => {
    expect(classifyThread({ ...base, waitingSince: '2026-12-30T09:00:00' })).toBe('focus');
    expect(classifyThread({ ...base, unreadCount: 2, contactId: 'c1' })).toBe('focus');
    expect(classifyThread({ ...base, unreadCount: 1 })).toBe('signal');
    expect(classifyThread(base)).toBe('noise');
    expect(inSegment({ ...base, waitingSince: 'x' }, 'signal')).toBe(true);
    expect(inSegment(base, 'signal')).toBe(false);
    expect(inSegment(base, 'noise')).toBe(true);
  });
  it('maps Jack folders onto real fields', () => {
    const local = { starred: new Set(['legacy:1']), draftKeys: new Set<string>() };
    expect(inFolder(base, 'inbox', local)).toBe(true);
    expect(inFolder({ ...base, status: 'archived' }, 'inbox', local)).toBe(false);
    expect(inFolder({ ...base, status: 'archived' }, 'archived', local)).toBe(true);
    expect(inFolder(base, 'favorites', local)).toBe(true);
    expect(inFolder(base, 'sent', local)).toBe(true);
    expect(inFolder({ ...base, waitingSince: 'x' }, 'sent', local)).toBe(false);
    expect(inFolder({ ...base, status: 'snoozed' }, 'reminders', local)).toBe(true);
    expect(inFolder({ ...base, assignedUserId: 'u2' }, 'shared', local)).toBe(true);
    expect(inFolder(base, 'spam', local)).toBe(false);
    expect(inFolder(base, 'all', local)).toBe(true);
  });
  it('matches saved views on people/subject/tags/flags', () => {
    const v = {
      people: 'pat@, example.org', subject: 'quote', tags: 'roofing',
      unreadOnly: false, linkedOnly: false, channel: 'all' as const,
    };
    expect(matchesSavedView(base, v)).toBe(true);
    expect(matchesSavedView(base, { ...v, people: 'sam@' })).toBe(false);
    expect(matchesSavedView(base, { ...v, unreadOnly: true })).toBe(false);
    expect(matchesSavedView({ ...base, contactId: 'c1' }, { ...v, linkedOnly: true })).toBe(true);
    expect(matchesSavedView({ ...base, channel: 'live_chat' }, { ...v, channel: 'email' })).toBe(false);
  });
  it('migrates starred saved views to favorites with modal defaults', () => {
    const views = parseSavedViews(JSON.stringify([
      { id: 'v9', name: 'Old', folder: 'starred', view: 'all', channel: 'all', search: '' },
    ]));
    expect(views[0]).toMatchObject({
      folder: 'favorites', people: '', matchFrom: ['From'], unreadOnly: false,
    });
  });
});
