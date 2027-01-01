/**
 * Tag colors (Jack 2027-01-01): one palette everywhere — Pastel Dream +
 * Nordic Minimal hues deepened to rich medium tones (mirrored as
 * --ds-tag-* tokens in index.css). A tag's SAVED color (Tag.color in the
 * workspace) wins; tags never recolored keep their deterministic
 * name-hash color. The DB defaults '#52677D' (schema) and '#cbd5e1'
 * (legacy auto-create) are sentinels meaning "not chosen" — they must
 * never override the derived color.
 */
export const TAG_PALETTE = [
  { hex: '#D95D43', name: 'Coral' },
  { hex: '#D94F7A', name: 'Rose' },
  { hex: '#A8740E', name: 'Amber' },
  { hex: '#2E9163', name: 'Mint' },
  { hex: '#4A7CC9', name: 'Sky' },
  { hex: '#8574BA', name: 'Lavender' },
  { hex: '#5B7A99', name: 'Nordic Slate' },
  { hex: '#64829E', name: 'Fjord' },
  { hex: '#587A9B', name: 'Steel Blue' },
  { hex: '#6E8199', name: 'Mist' },
] as const;

export const TAG_COLORS = TAG_PALETTE.map((c) => c.hex);

/** DB defaults that mean "user never picked a color". */
export const TAG_COLOR_SENTINELS = ['#52677d', '#cbd5e1'];

export function isSavedTagColor(color: string | null | undefined): color is string {
  return !!color && /^#[0-9a-fA-F]{6}$/.test(color) && !TAG_COLOR_SENTINELS.includes(color.toLowerCase());
}

/** Deterministic derived color for a tag name (stable hash). */
export function getTagColor(tagName: string): string {
  const key = (tagName || '').trim().toLowerCase();
  let hash = 5381;
  for (let i = 0; i < key.length; i++) hash = ((hash << 5) + hash + key.charCodeAt(i)) >>> 0;
  return TAG_PALETTE[hash % TAG_PALETTE.length].hex;
}

/** Saved color wins; sentinel/unset/invalid falls back to derived. */
export function resolveTagColor(tagName: string, saved?: string | null): string {
  return isSavedTagColor(saved) ? saved : getTagColor(tagName);
}
