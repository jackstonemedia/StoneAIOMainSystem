/**
 * Macro-standard Inbox — pure model helpers (design/data-model layer).
 *
 * Everything here is local and honest: starred threads, saved views and
 * compose drafts live on this device until a server model exists, and
 * Texts is a design/data-model only — segment math for the preview
 * composer, no Twilio account, no spend, nothing can send.
 */

export type MacroFolder =
  | 'inbox' | 'texts' | 'starred' | 'drafts' | 'scheduled' | 'sent' | 'spam' | 'trash';

export type ChannelChip = 'all' | 'email' | 'texts';

/** Folders with no server store yet — shown honestly, never faked. */
export const UNCONNECTED_FOLDERS: MacroFolder[] = ['scheduled', 'sent', 'spam', 'trash'];

export interface SavedView {
  id: string;
  name: string;
  folder: MacroFolder;
  view: string;
  channel: ChannelChip;
  search: string;
}

export function threadKey(source: string, id: string): string {
  return `${source}:${id}`;
}

export function toggleStarred(set: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

export function parseStringSet(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function parseSavedViews(raw: string | null): SavedView[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (v): v is SavedView =>
        v && typeof v.id === 'string' && typeof v.name === 'string' &&
        typeof v.folder === 'string' && typeof v.view === 'string',
    ).map((v) => ({
      ...v,
      channel: v.channel === 'email' || v.channel === 'texts' ? v.channel : 'all',
      search: typeof v.search === 'string' ? v.search : '',
    }));
  } catch {
    return [];
  }
}

/** Date-group header for the 42px row list. */
export function dateGroupLabel(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return 'Earlier';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Earlier';
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return 'This week';
  if (diffDays < 30) return 'This month';
  return 'Earlier';
}

/** Row date: time today, weekday this week, short date after. */
export function rowDateLabel(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const group = dateGroupLabel(iso, now);
  if (group === 'Today') {
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  if (group === 'Yesterday') return 'Yesterday';
  if (group === 'This week') return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, {
    month: 'short', day: 'numeric',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

// ── Texts segment math (preview only — nothing sends) ────────────────
// GSM-7: 160 chars in one segment, 153 per segment when concatenated.
// Anything outside the GSM-7 alphabet forces UCS-2: 70 / 67.
const GSM7 = new Set(
  ('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
    '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà').split(''),
);
// Extension-table characters cost two septets each.
const GSM7_EXT = new Set('^{}\\[~]|€'.split(''));

export interface SegmentInfo {
  chars: number;
  segments: number;
  encoding: 'GSM-7' | 'UCS-2';
  perSegment: number;
  remainingInSegment: number;
}

export function smsSegments(body: string): SegmentInfo {
  let septets = 0;
  let gsm = true;
  for (const ch of body) {
    if (GSM7.has(ch)) septets += 1;
    else if (GSM7_EXT.has(ch)) septets += 2;
    else { gsm = false; break; }
  }
  if (gsm) {
    const segments = septets === 0 ? 0 : septets <= 160 ? 1 : Math.ceil(septets / 153);
    const perSegment = segments <= 1 ? 160 : 153;
    return {
      chars: body.length,
      segments,
      encoding: 'GSM-7',
      perSegment,
      remainingInSegment: segments === 0 ? 160 : segments * perSegment - septets,
    };
  }
  const units = body.length; // UTF-16 code units, as carriers count
  const segments = units === 0 ? 0 : units <= 70 ? 1 : Math.ceil(units / 67);
  const perSegment = segments <= 1 ? 70 : 67;
  return {
    chars: body.length,
    segments,
    encoding: 'UCS-2',
    perSegment,
    remainingInSegment: segments === 0 ? 70 : segments * perSegment - units,
  };
}

// ── Library extraction from the open thread's real messages ──────────
export interface LibraryItems {
  links: string[];
  images: string[];
  attachments: string[];
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+/g;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif)(\?.*)?$/i;
const FILE_EXT = /\.(pdf|docx?|xlsx?|pptx?|csv|zip|txt)(\?.*)?$/i;

export function extractLibrary(bodies: string[]): LibraryItems {
  const links = new Set<string>();
  const images = new Set<string>();
  const attachments = new Set<string>();
  for (const body of bodies) {
    for (const url of body.match(URL_RE) ?? []) {
      const clean = url.replace(/[.,;:]+$/, '');
      if (IMAGE_EXT.test(clean)) images.add(clean);
      else if (FILE_EXT.test(clean)) attachments.add(clean);
      else links.add(clean);
    }
  }
  return { links: [...links], images: [...images], attachments: [...attachments] };
}

/** Command-palette filter: every query word must appear in the label. */
export function commandMatches(label: string, group: string, query: string): boolean {
  const hay = `${group} ${label}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}
