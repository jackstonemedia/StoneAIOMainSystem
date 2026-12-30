import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SECTION_ORDER,
  NOT_BUILT,
  filterBySearch,
  loadTreeState,
  reorderSections,
  saveTreeState,
  toggleFavorite,
} from '../macroTree';

describe('Conversations tree state', () => {
  it('defaults to Favorites / Direct / Team / Channels / External', () => {
    const state = loadTreeState(null);
    expect(state.order).toEqual(DEFAULT_SECTION_ORDER);
    expect(state.favorites).toEqual([]);
  });

  it('round-trips through storage and repairs a partial order', () => {
    let saved = '';
    saveTreeState(
      { setItem: (_k, v) => { saved = v; } },
      { order: ['external', 'favorites'], collapsed: { team: true }, favorites: ['team:1'] } as never,
    );
    const state = loadTreeState({ getItem: () => saved });
    expect(state.order[0]).toBe('external');
    expect(state.order).toHaveLength(DEFAULT_SECTION_ORDER.length);
    expect(new Set(state.order).size).toBe(DEFAULT_SECTION_ORDER.length);
    expect(state.collapsed.team).toBe(true);
    expect(state.favorites).toEqual(['team:1']);
  });

  it('falls back to defaults on corrupt storage', () => {
    expect(loadTreeState({ getItem: () => '{nope' }).order).toEqual(DEFAULT_SECTION_ORDER);
  });

  it('reorders sections by drag target and no-ops on self', () => {
    expect(reorderSections([...DEFAULT_SECTION_ORDER], 'external', 'favorites')[0]).toBe('external');
    expect(reorderSections([...DEFAULT_SECTION_ORDER], 'team', 'team')).toEqual(DEFAULT_SECTION_ORDER);
  });

  it('toggles favorites', () => {
    expect(toggleFavorite([], 'dm:u1')).toEqual(['dm:u1']);
    expect(toggleFavorite(['dm:u1'], 'dm:u1')).toEqual([]);
  });

  it('filters participants by name or role, case-insensitive', () => {
    const people = [
      { name: 'Mia Alvarez', role: 'admin' },
      { name: 'Sam Okafor', role: 'member' },
    ];
    expect(filterBySearch(people, 'mia', (p) => `${p.name} ${p.role}`)).toHaveLength(1);
    expect(filterBySearch(people, 'ADMIN', (p) => `${p.name} ${p.role}`)).toHaveLength(1);
    expect(filterBySearch(people, '  ', (p) => p.name)).toHaveLength(2);
  });

  it('states every backend gap plainly as not built', () => {
    for (const copy of Object.values(NOT_BUILT)) {
      expect(copy.toLowerCase()).toMatch(/not built|not available|do not notify|no .*api|no .*backend|plain text/);
    }
  });
});
