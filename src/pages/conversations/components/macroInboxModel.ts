/**
 * Macro-standard Inbox — pure model helpers (design/data-model layer).
 *
 * Everything here is local and honest: starred threads, saved views and
 * compose drafts live on this device until a server model exists, and
 * Texts is a design/data-model only — segment math for the preview
 * composer, no Twilio account, no spend, nothing can send.
 */

export type MacroFolder =
  | 'inbox' | 'favorites' | 'drafts' | 'sent' | 'scheduled' | 'reminders'
  | 'all' | 'archived' | 'shared' | 'spam' | 'trash' | 'texts';

export type ChannelChip = 'all' | 'email' | 'texts';

/** Folders with no server store yet — shown honestly, never faked. */
export const UNCONNECTED_FOLDERS: MacroFolder[] = ['scheduled'];

/** Inbox segmented triage (Jack's screenshots: Focus / Signal / Noise). */
export type InboxSegment = 'focus' | 'signal' | 'noise';

export interface SavedView {
  id: string;
  name: string;
  folder: MacroFolder;
  view: string;
  channel: ChannelChip;
  search: string;
  /** Create-view modal fields (device-local until a server model exists). */
  people: string;
  matchFrom: string[];
  subject: string;
  tags: string;
  unreadOnly: boolean;
  linkedOnly: boolean;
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
      // Migrate the pre-Jack-screenshots folder name.
      folder: (v.folder as string) === 'starred' ? 'favorites' : v.folder,
      channel: v.channel === 'email' || v.channel === 'texts' ? v.channel : 'all',
      search: typeof v.search === 'string' ? v.search : '',
      people: typeof v.people === 'string' ? v.people : '',
      matchFrom: Array.isArray(v.matchFrom)
        ? v.matchFrom.filter((x: unknown) => typeof x === 'string')
        : ['From'],
      subject: typeof v.subject === 'string' ? v.subject : '',
      tags: typeof v.tags === 'string' ? v.tags : '',
      unreadOnly: v.unreadOnly === true,
      linkedOnly: v.linkedOnly === true,
    }));
  } catch {
    return [];
  }
}

/** Date-group header, Jack's screenshots: (today, no header) /
 * Yesterday / Last 7 days / Earlier this month / Last month / Older. */
export function dateGroupLabel(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return 'Older';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Older';
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return 'Last 7 days';
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
    return 'Earlier this month';
  }
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  if (d.getFullYear() === lastMonth.getFullYear() && d.getMonth() === lastMonth.getMonth()) {
    return 'Last month';
  }
  return 'Older';
}

/** Row date: time today, "Dec 29" this year, "7/23/25" before that. */
export function rowDateLabel(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (dateGroupLabel(iso, now) === 'Today') {
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString(undefined, {
    month: 'numeric', day: 'numeric', year: '2-digit',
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

// ── Focus / Signal / Noise + folder + saved-view predicates ─────────
// No server classifier exists, so the split is a stated rule over real
// thread fields (shown in the filter menu), never an invented AI score:
//   Focus  — waiting on a reply, or unread from a linked CRM customer
//   Noise  — read, nobody waiting, no CRM link (bulk/notification-like)
//   Signal — everything else: the working inbox
export interface ClassifiableThread {
  unreadCount: number;
  waitingSince?: string | null;
  contactId: string | null;
  assignedUserId: string | null;
  status: string;
  subject: string | null;
  preview: string | null;
  contactLabel: string;
  contactEmail: string | null;
  channel: string;
  tags?: string[];
  starred?: boolean;
  hasOutbound?: boolean;
}

export function classifyThread(t: ClassifiableThread): InboxSegment {
  if (t.waitingSince || (t.unreadCount > 0 && t.contactId)) return 'focus';
  if (t.unreadCount === 0 && !t.waitingSince && !t.contactId) return 'noise';
  return 'signal';
}

/** Signal is the working inbox: Focus + Signal. Noise is its own tab. */
export function inSegment(t: ClassifiableThread, segment: InboxSegment): boolean {
  const c = classifyThread(t);
  if (segment === 'focus') return c === 'focus';
  if (segment === 'noise') return c === 'noise';
  return c !== 'noise';
}

const ARCHIVED = new Set(['archived', 'resolved']);

/**
 * Which Jack-screenshot folder a thread belongs to, from real fields.
 * Favorites/Drafts are device-local sets the caller passes in; Sent is
 * "latest message is ours" (waitingSince is null only then, per the
 * unified service); Reminders is the real snooze store; Shared is
 * assigned to a teammate. Scheduled/Spam/Trash have no store.
 */
export function inFolder(
  t: ClassifiableThread & { source: string; id: string },
  folder: MacroFolder,
  local: { starred: ReadonlySet<string>; draftKeys: ReadonlySet<string> },
): boolean {
  const key = threadKey(t.source, t.id);
  switch (folder) {
    case 'inbox':
      return !ARCHIVED.has(t.status) && !['snoozed', 'spam', 'trash', 'draft'].includes(t.status);
    case 'favorites':
      return t.starred === true || local.starred.has(key);
    case 'drafts':
      return t.status === 'draft' || local.draftKeys.has(key);
    case 'sent':
      return t.hasOutbound === true && !['spam', 'trash', 'draft'].includes(t.status);
    case 'reminders':
      return t.status === 'snoozed';
    case 'all':
      return !['spam', 'trash', 'draft'].includes(t.status);
    case 'archived':
      return ARCHIVED.has(t.status);
    case 'spam':
      return t.status === 'spam';
    case 'trash':
      return t.status === 'trash';
    case 'shared':
      return !!t.assignedUserId && !ARCHIVED.has(t.status) && !['spam', 'trash', 'draft'].includes(t.status);
    default:
      return false;
  }
}

/** Saved-view match over real fields; empty fields match everything. */
export function matchesSavedView(
  t: ClassifiableThread,
  v: Pick<SavedView, 'people' | 'subject' | 'tags' | 'unreadOnly' | 'linkedOnly' | 'channel'>,
): boolean {
  const terms = (raw: string) =>
    raw.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const people = terms(v.people);
  if (people.length) {
    const hay = `${t.contactLabel} ${t.contactEmail ?? ''}`.toLowerCase();
    if (!people.some((p) => hay.includes(p))) return false;
  }
  const subjects = terms(v.subject);
  if (subjects.length) {
    const hay = `${t.subject ?? ''} ${t.preview ?? ''}`.toLowerCase();
    if (!subjects.some((p) => hay.includes(p))) return false;
  }
  const tags = terms(v.tags);
  if (tags.length) {
    const own = (t.tags ?? []).map((x) => x.toLowerCase());
    if (!tags.some((p) => own.includes(p))) return false;
  }
  if (v.unreadOnly && t.unreadCount === 0) return false;
  if (v.linkedOnly && !t.contactId) return false;
  if (v.channel === 'email' && !['email', 'gmail', 'outlook'].includes(t.channel)) return false;
  return true;
}
