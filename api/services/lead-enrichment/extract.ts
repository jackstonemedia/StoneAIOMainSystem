/**
 * Deterministic, free extraction from a business's own published pages.
 *
 * Rules carried from Phase 0:
 * - Only values literally published on the page. Never guess/infer an email
 *   (no first.last@domain construction anywhere in this module).
 * - Generic inboxes (info@, estimates@, ...) are the outreach-safe route.
 *   Other published emails are recorded as published_email with provenance;
 *   using them for outreach needs a separate lawful basis.
 * - Owner name only when published next to an owner/founder/president title
 *   (or in a clearly ambiguous "meet X" form that routes to the Qwen gate).
 * - Regexes are length-bounded and name patterns stay case-sensitive.
 *   Phase 0 lost a run to catastrophic backtracking from a case-insensitive
 *   name pattern on long pages; input is also hard-capped before scanning.
 */

import { EnrichedField, EXTRACTOR_VERSION, FieldKind } from './types.js';

export const MAX_SCAN_CHARS = 200_000;

const GENERIC_LOCAL_PARTS = new Set([
  'info', 'contact', 'hello', 'office', 'sales', 'support', 'admin', 'team',
  'service', 'services', 'estimates', 'estimate', 'booking', 'bookings',
  'dispatch', 'customerservice', 'customer-service', 'inquiries', 'enquiries',
  'quotes', 'quote', 'scheduling', 'appointments', 'help', 'mail', 'general',
]);

/** Social/directory hosts are not the business's own site: never crawl them
 *  for enrichment (Phase 0 excluded 26 such URLs before selection). */
export const NON_OWN_SITE_HOSTS = new Set([
  'facebook.com', 'instagram.com', 'linkedin.com', 'x.com', 'twitter.com',
  'yelp.com', 'google.com', 'goo.gl', 'maps.google.com', 'bing.com',
  'duckduckgo.com', 'yellowpages.com', 'angi.com', 'angieslist.com',
  'thumbtack.com', 'houzz.com', 'bbb.org', 'nextdoor.com', 'tiktok.com',
  'youtube.com', 'pinterest.com', 'mapquest.com', 'superpages.com',
]);

export function normalizeDomain(raw: string): string {
  if (!raw) return '';
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    const host = url.hostname.toLowerCase();
    return host.startsWith('www.') ? host.slice(4) : host;
  } catch {
    return '';
  }
}

export function isOwnSiteDomain(domain: string): boolean {
  if (!domain || !domain.includes('.')) return false;
  for (const blocked of NON_OWN_SITE_HOSTS) {
    if (domain === blocked || domain.endsWith(`.${blocked}`)) return false;
  }
  return true;
}

export function classifyEmail(email: string): 'generic' | 'published' {
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  return GENERIC_LOCAL_PARTS.has(local) ? 'generic' : 'published';
}

/** NANP validation: area + exchange start 2-9, reject fictional 555-01xx. */
export function normalizePhone(raw: string): string {
  let digits = (raw ?? '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  if (digits.length !== 10) return '';
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return '';
  if (digits.slice(3, 6) === '555' && digits[6] === '0' && digits[7] === '1') return '';
  return `+1${digits}`;
}

const ENTITY_MAP: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'",
  '&apos;': "'", '&nbsp;': ' ',
};

export function htmlToText(html: string): string {
  const capped = html.slice(0, MAX_SCAN_CHARS);
  return capped
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp);|&#39;/g, (m) => ENTITY_MAP[m] ?? ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function snippetAround(text: string, needle: string): string {
  const idx = text.toLowerCase().indexOf(needle.toLowerCase());
  if (idx === -1) return text.slice(0, 240);
  const start = Math.max(0, idx - 80);
  return text.slice(start, start + 240).trim();
}

export interface PageInput {
  url: string;
  html: string;
  /** homepage | contact | about | team | other — owner extraction is
   *  restricted to about/team pages, as in Phase 0. */
  pageKind: 'homepage' | 'contact' | 'about' | 'team' | 'other';
}

export interface ExtractOptions {
  siteDomain: string;
  observedAt: string;
}

function makeField(
  kind: FieldKind,
  value: string,
  confidence: number,
  page: PageInput,
  text: string,
  observedAt: string,
): EnrichedField {
  return {
    kind,
    value,
    confidence,
    provenance: {
      sourceUrl: page.url,
      method: 'deterministic_parser',
      observedAt,
      extractorVersion: EXTRACTOR_VERSION,
      licenseBasis: 'published_on_business_own_site',
      evidenceSnippet: snippetAround(text, value),
    },
  };
}

const EMAIL_RE = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,80}\.[A-Za-z]{2,24}/g;
const MAILTO_RE = /href\s*=\s*["']mailto:([^"'?]+)/gi;
const TEL_RE = /href\s*=\s*["']tel:([^"']+)/gi;
const PHONE_TEXT_RE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/g;
const FORM_RE = /<form\b[^>]*>/gi;
const FORM_ACTION_RE = /action\s*=\s*["']([^"']+)["']/i;
const ANCHOR_RE = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi;

const ASSET_EMAIL_SUFFIXES = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.css', '.js'];

function isPlausibleEmail(email: string): boolean {
  if (ASSET_EMAIL_SUFFIXES.some((s) => email.endsWith(s))) return false;
  const [local, domain] = email.split('@');
  if (!local || !domain || local.startsWith('.') || local.endsWith('.')) return false;
  if (domain.startsWith('-') || domain.includes('..')) return false;
  // Placeholder/template addresses publishers leave in themes.
  if (['example.com', 'domain.com', 'yourdomain.com', 'email.com'].includes(domain)) return false;
  return true;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function extractEmails(page: PageInput, text: string, opts: ExtractOptions): EnrichedField[] {
  const found = new Map<string, number>(); // email -> confidence
  for (const match of page.html.slice(0, MAX_SCAN_CHARS).matchAll(MAILTO_RE)) {
    const email = safeDecode(match[1]).trim().toLowerCase();
    if (isPlausibleEmail(email)) found.set(email, 0.95);
  }
  for (const match of text.matchAll(EMAIL_RE)) {
    const email = match[0].toLowerCase();
    if (isPlausibleEmail(email) && !found.has(email)) found.set(email, 0.9);
  }
  const fields: EnrichedField[] = [];
  for (const [email, confidence] of found) {
    const emailDomain = normalizeDomain(email.split('@')[1] ?? '');
    const onOwnDomain =
      emailDomain === opts.siteDomain || emailDomain.endsWith(`.${opts.siteDomain}`);
    const generic = classifyEmail(email) === 'generic';
    // A generic inbox on someone else's domain (web designer, platform) is
    // not this business's route — drop it. A named published address (often
    // a gmail the business itself publishes) is kept, labeled published.
    if (generic && !onOwnDomain) continue;
    fields.push(
      makeField(
        generic ? 'generic_email' : 'published_email',
        email,
        onOwnDomain ? confidence : Math.min(confidence, 0.8),
        page,
        text,
        opts.observedAt,
      ),
    );
  }
  return fields;
}

export function extractPhones(page: PageInput, text: string, opts: ExtractOptions): EnrichedField[] {
  const found = new Map<string, number>();
  for (const match of page.html.slice(0, MAX_SCAN_CHARS).matchAll(TEL_RE)) {
    const phone = normalizePhone(safeDecode(match[1]));
    if (phone) found.set(phone, 0.95);
  }
  for (const match of text.matchAll(PHONE_TEXT_RE)) {
    const phone = normalizePhone(match[0]);
    if (phone && !found.has(phone)) found.set(phone, 0.85);
  }
  return [...found.entries()].map(([phone, confidence]) =>
    makeField('phone', phone, confidence, page, text, opts.observedAt),
  );
}

export function extractContactForm(
  page: PageInput,
  text: string,
  opts: ExtractOptions,
): EnrichedField[] {
  const html = page.html.slice(0, MAX_SCAN_CHARS);
  const formMatch = FORM_RE.exec(html);
  FORM_RE.lastIndex = 0;
  if (formMatch) {
    const action = FORM_ACTION_RE.exec(formMatch[0])?.[1];
    let formUrl = page.url;
    if (action) {
      try {
        formUrl = new URL(action, page.url).toString();
      } catch {
        formUrl = page.url;
      }
    }
    return [makeField('contact_form_url', formUrl, 0.9, page, text, opts.observedAt)];
  }
  // No <form> here: a same-site link to a contact/quote page is still a
  // published contact route, at lower confidence.
  for (const match of html.matchAll(ANCHOR_RE)) {
    const href = match[1];
    const label = htmlToText(match[2]).toLowerCase();
    if (!/(contact|quote|estimate|book|get started)/.test(`${href.toLowerCase()} ${label}`)) {
      continue;
    }
    try {
      const resolved = new URL(href, page.url);
      if (normalizeDomain(resolved.hostname) !== opts.siteDomain) continue;
      if (!/^\/(contact|quote|estimate|book)/.test(resolved.pathname.toLowerCase())) continue;
      return [
        makeField('contact_form_url', resolved.toString(), 0.7, page, text, opts.observedAt),
      ];
    } catch {
      continue;
    }
  }
  return [];
}

/** Words that look like names to a regex but are not people. Phase 0's raw
 *  heuristic captured things like "Senior Vice"; this list is the guard. */
const NON_NAME_WORDS = new Set([
  'senior', 'vice', 'president', 'owner', 'founder', 'principal', 'our',
  'the', 'meet', 'about', 'team', 'contact', 'general', 'manager',
  'director', 'chief', 'executive', 'officer', 'licensed', 'insured',
  'family', 'owned', 'operated', 'since', 'years', 'experience', 'free',
  'estimates', 'estimate', 'service', 'services', 'quality', 'trusted',
]);

function isPlausibleName(name: string): boolean {
  const parts = name.split(' ');
  if (parts.length < 2 || parts.length > 3) return false;
  return parts.every(
    (p) => /^[A-Z][a-z]{1,20}$/.test(p) && !NON_NAME_WORDS.has(p.toLowerCase()),
  );
}

const NAME = '([A-Z][a-z]{1,20}(?: [A-Z][a-z]{1,20}){1,2})';
// Keywords are matched case-insensitively by character class, names stay
// case-sensitive (see header note on backtracking). No inline (?i:) groups:
// support varies across Node versions.
const TITLE = '(?:[Oo]wner|[Ff]ounder|[Pp]resident|[Pp]rincipal)';
const OWNER_PATTERNS: Array<{ re: RegExp; confidence: number }> = [
  { re: new RegExp(`${TITLE}\\s*[:\\-]\\s*${NAME}`), confidence: 0.92 },
  { re: new RegExp(`${NAME}\\s*,\\s*${TITLE}\\b`), confidence: 0.9 },
  { re: new RegExp(`[Ff]ounded by ${NAME}`), confidence: 0.85 },
  { re: new RegExp(`(?:[Mm]eet|[Aa]bout) ${NAME}`), confidence: 0.55 },
  { re: new RegExp(`${NAME} (?:and (?:his|her) team|leads our team)`), confidence: 0.6 },
];

export interface OwnerCandidate {
  name: string;
  confidence: number;
  /** Bounded snippet around the match — the only text a Qwen call may see. */
  snippet: string;
}

/**
 * Best owner candidate on an about/team page. Confidence >= 0.85 is settled
 * deterministically; 0.40-0.84 is the ambiguous band for the Qwen gate;
 * below that (or no match) we spend nothing.
 */
export function parseOwnerCandidate(text: string): OwnerCandidate | null {
  const capped = text.slice(0, MAX_SCAN_CHARS);
  let best: OwnerCandidate | null = null;
  for (const { re, confidence } of OWNER_PATTERNS) {
    const match = re.exec(capped);
    if (!match) continue;
    // Trim trailing non-name words the 3-word capture may have swallowed.
    let name = match[1];
    while (name.split(' ').length > 2 && !isPlausibleName(name)) {
      name = name.split(' ').slice(0, -1).join(' ');
    }
    if (!isPlausibleName(name)) continue;
    if (!best || confidence > best.confidence) {
      best = { name, confidence, snippet: snippetAround(capped, name).slice(0, 1200) };
    }
  }
  return best;
}

export function ownerField(
  candidate: OwnerCandidate,
  page: PageInput,
  observedAt: string,
  method: 'deterministic_parser' | 'qwen_ambiguous_extract' = 'deterministic_parser',
): EnrichedField {
  return {
    kind: 'owner_name',
    value: candidate.name,
    confidence: candidate.confidence,
    provenance: {
      sourceUrl: page.url,
      method,
      observedAt,
      extractorVersion: EXTRACTOR_VERSION,
      licenseBasis: 'published_on_business_own_site',
      evidenceSnippet: candidate.snippet.slice(0, 240),
    },
  };
}

/** Same-site candidate pages worth one polite fetch, in priority order. */
export function discoverCandidateLinks(
  page: PageInput,
  siteDomain: string,
): Array<{ url: string; pageKind: PageInput['pageKind'] }> {
  const seen = new Set<string>();
  const ranked: Array<{ url: string; pageKind: PageInput['pageKind']; rank: number }> = [];
  for (const match of page.html.slice(0, MAX_SCAN_CHARS).matchAll(ANCHOR_RE)) {
    let resolved: URL;
    try {
      resolved = new URL(match[1], page.url);
    } catch {
      continue;
    }
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') continue;
    if (normalizeDomain(resolved.hostname) !== siteDomain) continue;
    const path = resolved.pathname.toLowerCase().replace(/\/+$/, '') || '/';
    if (path === '/' || seen.has(path)) continue;
    let pageKind: PageInput['pageKind'] | null = null;
    let rank = 99;
    if (/\/(contact|quote|estimate|book)/.test(path)) { pageKind = 'contact'; rank = 1; }
    else if (/\/(about|our-story|company)/.test(path)) { pageKind = 'about'; rank = 2; }
    else if (/\/(team|staff|people|meet)/.test(path)) { pageKind = 'team'; rank = 3; }
    if (!pageKind) continue;
    seen.add(path);
    ranked.push({ url: resolved.toString(), pageKind, rank });
  }
  return ranked
    .sort((a, b) => a.rank - b.rank)
    .map(({ url, pageKind }) => ({ url, pageKind }));
}

/** Dedupe by kind+value, keeping the highest-confidence provenance. */
export function dedupeFields(fields: EnrichedField[]): EnrichedField[] {
  const byKey = new Map<string, EnrichedField>();
  for (const field of fields) {
    const key = `${field.kind}:${field.value.toLowerCase()}`;
    const existing = byKey.get(key);
    if (!existing || field.confidence > existing.confidence) byKey.set(key, field);
  }
  return [...byKey.values()].sort(
    (a, b) => a.kind.localeCompare(b.kind) || b.confidence - a.confidence,
  );
}
