import { describe, it, expect } from 'vitest';
import { getTagColor, resolveTagColor, isSavedTagColor, TAG_PALETTE } from '../tagColors';

describe('tag color resolution', () => {
  it('saved color wins over derived', () => {
    expect(resolveTagColor('VIP', '#2E9163')).toBe('#2E9163');
  });
  it('DB sentinel defaults never override derived', () => {
    expect(resolveTagColor('VIP', '#52677D')).toBe(getTagColor('VIP'));
    expect(resolveTagColor('VIP', '#cbd5e1')).toBe(getTagColor('VIP'));
    expect(resolveTagColor('VIP', null)).toBe(getTagColor('VIP'));
    expect(resolveTagColor('VIP', 'not-a-color')).toBe(getTagColor('VIP'));
  });
  it('derived is deterministic, case-insensitive, in palette', () => {
    expect(getTagColor('VIP')).toBe(getTagColor(' vip '));
    expect(TAG_PALETTE.map((c) => c.hex)).toContain(getTagColor('anything'));
    expect(TAG_PALETTE.every((c) => c.name.length > 0)).toBe(true);
  });
  it('isSavedTagColor', () => {
    expect(isSavedTagColor('#D95D43')).toBe(true);
    expect(isSavedTagColor('#52677d')).toBe(false);
    expect(isSavedTagColor(undefined)).toBe(false);
  });
});
