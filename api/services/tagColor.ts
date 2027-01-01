/** Server mirror of src/lib/tagColors.ts palette — keep hexes in sync. */
export const TAG_PALETTE_HEXES = [
  '#D95D43', '#D94F7A', '#A8740E', '#2E9163', '#4A7CC9',
  '#8574BA', '#5B7A99', '#64829E', '#587A9B', '#6E8199',
] as const;
/** Sentinel stored when the user never picked a color (derived on read). */
export const TAG_COLOR_UNSET = '#52677D';

/** Returns normalized palette hex, undefined for unset, null for invalid. */
export function validateTagColor(color: unknown): string | undefined | null {
  if (color === undefined || color === null || color === '') return undefined;
  if (typeof color !== 'string') return null;
  const match = TAG_PALETTE_HEXES.find((h) => h.toLowerCase() === color.trim().toLowerCase());
  return match ?? null;
}
