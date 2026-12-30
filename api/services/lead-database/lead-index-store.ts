/**
 * Isolated lead-index query layer — SEPARATE STORAGE, by Jack's direction.
 *
 * Lead business data (the ~20M-row US index, provenance) lives in a local
 * file store and is NEVER loaded into production Postgres/Railway and
 * never joined against Stone tables. This module is the only read path.
 * Workspace state (credits, unlocks, suppression) lives in the Stone DB;
 * the two meet only via the external `businessId` string on LeadUnlock.
 *
 * Adapters (zero new dependencies, zero spend):
 *   - SqliteLeadIndexStore — node:sqlite, opened READ-ONLY.
 *     LEAD_INDEX_SQLITE_PATH points at the isolated file database. Two
 *     schemas are read:
 *       * REAL full-US load (2026-12-29): table `lead_businesses_live`
 *         (gers_id, trade, zip5, lat/lon, sources, release, showable…)
 *         built by scripts/lead-database full_load — 20,093,995 rows.
 *       * Legacy MVP sample schema: lead_businesses / lead_contacts /
 *         lead_business_sources.
 *     Schema is detected once from sqlite_master; an unrecognized file
 *     fails closed (LEAD_INDEX_UNAVAILABLE) instead of guessing.
 *   - JsonlLeadIndexStore — LEAD_INDEX_JSONL_PATH (sample/dev, tests).
 *   - InMemoryLeadIndexStore — tests.
 *
 * Fail-closed: no env path, a missing file, or an unreadable/unknown
 * schema => LEAD_INDEX_UNAVAILABLE. Results are never fabricated and
 * the index is never silently swapped for demo data.
 *
 * Honesty rules for the real load: it contains business records only —
 * no owner name, no owner email, no mobile. A non-generic published
 * email is stored as a contact with role/emailKind "unknown" (never
 * relabeled owner); the mainline phone is never relabeled mobile.
 * Only showable (tier A/B), non-closed rows are searchable.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { LeadDatabaseError } from './provider-gate.js';

export interface LeadContactRecord {
  fullName?: string | null;
  role: string; // owner|officer|manager|registered_agent|unknown — never relabeled
  email?: string | null;
  emailKind?: string | null; // generic|owner|unknown
  phone?: string | null;
  phoneKind?: string | null; // mainline|mobile|unknown — mainline never relabeled mobile
  method: string; // published|inferred|licensed|claimed|mock
  verificationStatus: string; // verified|risky|catch_all|unverified|invalid
  confidence?: number | null;
  source?: string | null;
  evidenceUrl?: string | null;
  observedAt?: string | null;
}

export interface LeadSourceRecord {
  source: string;
  sourceRecordId?: string | null;
  licenseBasis?: string | null;
  sourceUrl?: string | null;
  retrievedAt?: string | null;
  confidence?: number | null;
}

export interface LeadBusinessRecord {
  id: string;
  name: string;
  normalizedName?: string;
  trade?: string | null;
  categories?: string[];
  addressLine1?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string;
  latitude?: number | null;
  longitude?: number | null;
  website?: string | null;
  domainNormalized?: string | null;
  mainPhone?: string | null;
  genericEmail?: string | null;
  status: string; // active|closed|unknown
  confidence?: number | null;
  qualityTier?: string | null; // A|B|C from the real load
  release?: string | null; // dataset release, e.g. 2026-12-16.0
  distanceMi?: number | null; // set when the search had a center
  contacts: LeadContactRecord[];
  sources: LeadSourceRecord[];
  lastSeenAt?: string | null;
}

export interface LeadSearchQuery {
  trade?: string;
  city?: string;
  state?: string;
  zip?: string;
  lat?: number;
  lng?: number;
  radiusMi?: number;
  hasWebsite?: boolean;
  hasEmail?: boolean;
  ownerIdentified?: boolean;
  limit: number;
  offset: number;
}

export interface LeadIndexStore {
  readonly kind: string;
  search(query: LeadSearchQuery): Promise<{ rows: LeadBusinessRecord[]; total: number }>;
  /**
   * hint.normalizedName (from the search row) lets the real-schema
   * adapter use the normalized_name index: the 20M-row file has no
   * gers_id index yet, and an unhinted id lookup would full-scan for
   * minutes and block the event loop — so it fails closed instead.
   * When a build adds a gers_id index, the hint becomes unnecessary
   * (detected automatically).
   */
  getById(
    id: string,
    hint?: { normalizedName?: string | null },
  ): Promise<LeadBusinessRecord | null>;
  /**
   * Approximate center for a city/ZIP taken from the index itself
   * (mean lat/lng of matching businesses) — no geocoding service, $0.
   * Returns null when the place is not in the index.
   */
  resolveCenter?(place: {
    city?: string;
    state?: string;
    zip?: string;
  }): Promise<{ lat: number; lng: number } | null>;
}

/** UI label / free-text trade -> index trade value. Unknown trades pass
 *  through normalized (they simply match nothing — honest empty). */
const TRADE_ALIASES: Record<string, string> = {
  painting: 'painting',
  painters: 'painting',
  painter: 'painting',
  plumbing: 'plumbing',
  plumbers: 'plumbing',
  hvac: 'hvac',
  electrical: 'electrical',
  electricians: 'electrical',
  roofing: 'roofing',
  roofers: 'roofing',
  landscaping: 'landscaping',
  cleaning: 'cleaning',
  flooring: 'flooring',
  'fence & deck': 'fence_deck',
  fence_deck: 'fence_deck',
  'fence and deck': 'fence_deck',
  remodeling: 'remodeling',
  'general contractor': 'general_contractor',
  general_contractor: 'general_contractor',
  handyman: 'handyman',
};

export function normalizeTrade(v?: string | null): string | undefined {
  if (!v?.trim()) return undefined;
  const key = v.trim().toLowerCase();
  return TRADE_ALIASES[key] ?? key.replace(/\s+/g, '_');
}

export function haversineMi(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3958.8;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function matchesFilters(r: LeadBusinessRecord, q: LeadSearchQuery): boolean {
  if (q.hasWebsite && !r.website) return false;
  if (q.hasEmail && !r.genericEmail && !r.contacts.some((c) => c.email)) return false;
  if (q.ownerIdentified && !r.contacts.some((c) => c.fullName)) return false;
  return true;
}

/** Shared filter/sort/page so every adapter returns identical semantics. */
export function applySearch(
  records: LeadBusinessRecord[],
  q: LeadSearchQuery,
): { rows: LeadBusinessRecord[]; total: number } {
  const trade = normalizeTrade(q.trade);
  const city = q.city?.trim().toLowerCase();
  const state = q.state?.trim().toUpperCase();
  const zip = q.zip?.trim();
  const filtered = records.filter((r) => {
    if (r.status === 'closed') return false;
    if (trade && normalizeTrade(r.trade) !== trade) return false;
    if (city && String(r.city ?? '').toLowerCase() !== city) return false;
    if (state && String(r.state ?? '').toUpperCase() !== state) return false;
    if (zip && String(r.postalCode ?? '') !== zip) return false;
    if (!matchesFilters(r, q)) return false;
    if (q.radiusMi != null && q.lat != null && q.lng != null) {
      if (r.latitude == null || r.longitude == null) return false;
      const d = haversineMi(q.lat, q.lng, r.latitude, r.longitude);
      if (d > q.radiusMi) return false;
      r.distanceMi = Math.round(d * 10) / 10;
    }
    return true;
  });
  filtered.sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
  return { rows: filtered.slice(q.offset, q.offset + q.limit), total: filtered.length };
}

function centerOf(records: LeadBusinessRecord[], place: { city?: string; state?: string; zip?: string }) {
  const city = place.city?.trim().toLowerCase();
  const state = place.state?.trim().toUpperCase();
  const zip = place.zip?.trim();
  const pts = records.filter((r) => {
    if (r.latitude == null || r.longitude == null) return false;
    if (zip) return String(r.postalCode ?? '') === zip;
    if (city && String(r.city ?? '').toLowerCase() !== city) return false;
    if (state && String(r.state ?? '').toUpperCase() !== state) return false;
    return Boolean(city || state);
  });
  if (!pts.length) return null;
  return {
    lat: pts.reduce((s, r) => s + (r.latitude as number), 0) / pts.length,
    lng: pts.reduce((s, r) => s + (r.longitude as number), 0) / pts.length,
  };
}

export class InMemoryLeadIndexStore implements LeadIndexStore {
  readonly kind = 'memory';
  constructor(private records: LeadBusinessRecord[]) {}
  async search(q: LeadSearchQuery) {
    return applySearch(this.records.map((r) => ({ ...r })), q);
  }
  async getById(id: string) {
    return this.records.find((r) => r.id === id) ?? null;
  }
  async resolveCenter(place: { city?: string; state?: string; zip?: string }) {
    return centerOf(this.records, place);
  }
}

export class JsonlLeadIndexStore implements LeadIndexStore {
  readonly kind = 'jsonl';
  private cache: { mtimeMs: number; records: LeadBusinessRecord[] } | null = null;
  constructor(private path: string) {}
  private load(): LeadBusinessRecord[] {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(this.path);
    } catch {
      throw indexUnavailable(`Lead index file not found: ${this.path}`);
    }
    if (this.cache && this.cache.mtimeMs === stat.mtimeMs) return this.cache.records;
    const records = fs
      .readFileSync(this.path, 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => {
        const r = JSON.parse(l);
        return { contacts: [], sources: [], status: 'unknown', ...r } as LeadBusinessRecord;
      });
    this.cache = { mtimeMs: stat.mtimeMs, records };
    return records;
  }
  async search(q: LeadSearchQuery) {
    return applySearch(this.load().map((r) => ({ ...r })), q);
  }
  async getById(id: string) {
    return this.load().find((r) => r.id === id) ?? null;
  }
  async resolveCenter(place: { city?: string; state?: string; zip?: string }) {
    return centerOf(this.load(), place);
  }
}

function indexUnavailable(message: string): LeadDatabaseError {
  return new LeadDatabaseError(503, 'LEAD_INDEX_UNAVAILABLE', message);
}

/** Parse "Microsoft/microsoft (CDLA-Permissive-2.0); Overture/overture (…)"
 *  into provenance rows. Unparseable text is kept verbatim as one source. */
export function parseSources(
  raw: unknown,
  opts: { recordId?: string | null; release?: string | null; confidence?: number | null } = {},
): LeadSourceRecord[] {
  const retrievedAt = releaseDate(opts.release);
  if (typeof raw !== 'string' || !raw.trim()) {
    return opts.release
      ? [{ source: `Overture Places ${opts.release}`, sourceRecordId: opts.recordId ?? null, retrievedAt, confidence: opts.confidence ?? null }]
      : [];
  }
  return raw
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = part.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
      return {
        source: m ? m[1].trim() : part,
        licenseBasis: m ? m[2].trim() : null,
        sourceRecordId: opts.recordId ?? null,
        retrievedAt,
        confidence: opts.confidence ?? null,
      };
    });
}

/** "2026-12-16.0" -> "2026-12-16" (dataset release date). */
export function releaseDate(release?: string | null): string | null {
  const m = typeof release === 'string' ? release.match(/^(\d{4}-\d{2}-\d{2})/) : null;
  return m ? m[1] : null;
}

/**
 * Read-only SQLite adapter (node:sqlite — no dependency, no server, no
 * Railway). Real-schema searches are fully SQL-side (indexed trade/state,
 * state/city, zip5, lat/lon bbox + haversine refine) with a real COUNT
 * total and LIMIT/OFFSET paging, so a 20M-row file is never scanned
 * into memory. Name-contains search is deliberately NOT offered here:
 * it full-scans (~3.2s measured) until the search-index stream lands
 * an FTS/trigram index.
 */
export class SqliteLeadIndexStore implements LeadIndexStore {
  readonly kind = 'sqlite';
  private db: any;
  private schema: 'live' | 'legacy' | null = null;
  private indexes = new Set<string>();
  private hasGersIndex = false;
  constructor(private path: string) {}

  private open(): any {
    if (!this.db) {
      if (!fs.existsSync(this.path)) {
        throw indexUnavailable(
          `Lead index file not found at LEAD_INDEX_SQLITE_PATH (${this.path}). ` +
            'Search is unavailable; nothing was charged.',
        );
      }
      try {
        const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
        this.db = new DatabaseSync(this.path, { readOnly: true });
        const tables = new Set(
          this.db
            .prepare("SELECT name FROM sqlite_master WHERE type='table'")
            .all()
            .map((r: any) => r.name),
        );
        this.indexes = new Set(
          this.db
            .prepare("SELECT name FROM sqlite_master WHERE type='index'")
            .all()
            .map((r: any) => r.name),
        );
        for (const idx of this.indexes) {
          const cols = this.db
            .prepare(`PRAGMA index_info(${JSON.stringify(idx)})`)
            .all()
            .map((r: any) => r.name);
          if (cols.length === 1 && cols[0] === 'gers_id') this.hasGersIndex = true;
        }
        if (tables.has('lead_businesses_live')) this.schema = 'live';
        else if (tables.has('lead_businesses')) this.schema = 'legacy';
        else {
          throw indexUnavailable(
            'Lead index file has no recognized lead table ' +
              '(expected lead_businesses_live or lead_businesses). Search is unavailable.',
          );
        }
      } catch (e) {
        this.db = undefined;
        if (e instanceof LeadDatabaseError) throw e;
        throw indexUnavailable(`Lead index could not be opened read-only: ${(e as Error).message}`);
      }
    }
    return this.db;
  }

  // ── Real full-US schema (lead_businesses_live) ──────────────────────────

  private mapLiveRow(r: any): LeadBusinessRecord {
    const contacts: LeadContactRecord[] = [];
    // Non-generic published email: a contact route exists, but whose it
    // is was NOT established by the load — role/kind stay "unknown".
    if (r.email && !r.email_generic) {
      contacts.push({
        fullName: null,
        role: 'unknown',
        email: r.email,
        emailKind: 'unknown',
        phone: null,
        phoneKind: null,
        method: 'published',
        verificationStatus: 'unverified',
        confidence: r.confidence ?? null,
        source: 'overture',
        observedAt: releaseDate(r.release),
      });
    }
    const categories = [r.category, r.basic_category].filter(
      (c: any, i: number, a: any[]) => c && a.indexOf(c) === i,
    );
    return {
      id: r.gers_id,
      name: r.name,
      normalizedName: r.normalized_name,
      trade: r.trade ?? null,
      categories,
      addressLine1: r.address ?? null,
      city: r.city ?? null,
      state: r.state ?? null,
      postalCode: r.zip5 ?? null,
      country: 'US',
      latitude: r.lat ?? null,
      longitude: r.lon ?? null,
      website: r.website ?? null,
      domainNormalized: r.domain ?? null,
      mainPhone: r.phone ?? null,
      genericEmail: r.email && r.email_generic ? r.email : null,
      status:
        r.operating_status === 'permanently_closed' || r.operating_status === 'closed'
          ? 'closed'
          : r.operating_status === 'open'
            ? 'active'
            : 'unknown',
      confidence: r.confidence ?? null,
      qualityTier: r.quality_tier ?? null,
      release: r.release ?? null,
      lastSeenAt: releaseDate(r.release),
      contacts,
      sources: parseSources(r.sources, {
        recordId: r.gers_id,
        release: r.release,
        confidence: r.confidence,
      }),
    };
  }

  private liveWhere(q: LeadSearchQuery): { where: string[]; params: any[] } {
    const where: string[] = [
      'showable = 1',
      "operating_status IS NOT 'permanently_closed'",
      "operating_status IS NOT 'closed'",
    ];
    const params: any[] = [];
    const trade = normalizeTrade(q.trade);
    if (trade) { where.push('trade = ?'); params.push(trade); }
    if (q.state) { where.push('state = ?'); params.push(q.state.trim().toUpperCase()); }
    if (q.zip) { where.push('zip5 = ?'); params.push(q.zip.trim()); }
    if (q.city) {
      const variants = cityVariants(q.city);
      where.push(`city IN (${variants.map(() => '?').join(',')})`);
      params.push(...variants);
    }
    if (q.hasWebsite) where.push('website IS NOT NULL');
    if (q.hasEmail) where.push('email IS NOT NULL');
    // The real load has no owner identification yet — honest zero, and
    // the UI says owner routes arrive with enrichment, not a guess.
    if (q.ownerIdentified) where.push('1 = 0');
    if (q.radiusMi != null && q.lat != null && q.lng != null) {
      const dLat = q.radiusMi / 69;
      const dLng = q.radiusMi / (69 * Math.max(0.2, Math.cos((q.lat * Math.PI) / 180)));
      where.push('lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?');
      params.push(q.lat - dLat, q.lat + dLat, q.lng - dLng, q.lng + dLng);
    }
    return { where, params };
  }

  private liveIndexHint(q: LeadSearchQuery): string {
    const hasCenter = q.radiusMi != null && q.lat != null && q.lng != null;
    const pick = (name: string) =>
      this.indexes.has(name) ? ` INDEXED BY ${name}` : '';
    if (q.zip) return pick('idx_live_zip5');
    if (hasCenter && !normalizeTrade(q.trade)) return pick('idx_live_lat_lon');
    if (normalizeTrade(q.trade)) return pick('idx_lead_businesses_live_showable_trade_state');
    if (q.state) return pick('idx_lead_businesses_live_state_city');
    return '';
  }

  private async searchLive(q: LeadSearchQuery) {
    const db = this.open();
    const { where, params } = this.liveWhere(q);
    const hint = this.liveIndexHint(q);
    const hasCenter = q.radiusMi != null && q.lat != null && q.lng != null;
    if (!hasCenter) {
      const total = db
        .prepare(`SELECT COUNT(*) AS n FROM lead_businesses_live${hint} WHERE ${where.join(' AND ')}`)
        .get(...params).n as number;
      const rows = db
        .prepare(
          `SELECT * FROM lead_businesses_live${hint} WHERE ${where.join(' AND ')}
           ORDER BY confidence DESC LIMIT ? OFFSET ?`,
        )
        .all(...params, q.limit, q.offset);
      return { rows: rows.map((r: any) => this.mapLiveRow(r)), total };
    }
    // Radius: bbox prefilter (lat/lon index), exact haversine refine in
    // JS. Candidate cap bounds a dense-metro 50mi scan; total counts
    // matches inside the cap (trade-filtered searches stay far below it).
    const CAP = 20000;
    const candidates = db
      .prepare(
        `SELECT * FROM lead_businesses_live${hint} WHERE ${where.join(' AND ')}
         ORDER BY confidence DESC LIMIT ${CAP}`,
      )
      .all(...params);
    const within: LeadBusinessRecord[] = [];
    for (const raw of candidates) {
      const d = haversineMi(q.lat as number, q.lng as number, raw.lat, raw.lon);
      if (d <= (q.radiusMi as number)) {
        const rec = this.mapLiveRow(raw);
        rec.distanceMi = Math.round(d * 10) / 10;
        within.push(rec);
      }
    }
    within.sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
    return { rows: within.slice(q.offset, q.offset + q.limit), total: within.length };
  }

  // ── Legacy MVP schema (lead_businesses + contacts + sources) ────────────

  private hydrateLegacy(rows: any[]): LeadBusinessRecord[] {
    if (!rows.length) return [];
    const db = this.open();
    const ids = rows.map((r) => r.id);
    const marks = ids.map(() => '?').join(',');
    const contacts = db
      .prepare(`SELECT * FROM lead_contacts WHERE business_id IN (${marks})`)
      .all(...ids);
    const sources = db
      .prepare(`SELECT * FROM lead_business_sources WHERE business_id IN (${marks})`)
      .all(...ids);
    const byBiz = (list: any[]) => {
      const m = new Map<string, any[]>();
      for (const x of list) m.set(x.business_id, [...(m.get(x.business_id) ?? []), x]);
      return m;
    };
    const cMap = byBiz(contacts);
    const sMap = byBiz(sources);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      normalizedName: r.normalized_name,
      trade: r.trade,
      categories: safeJsonArray(r.categories_json),
      addressLine1: r.address_line1,
      city: r.city,
      state: r.state,
      postalCode: r.postal_code,
      country: r.country ?? 'US',
      latitude: r.latitude,
      longitude: r.longitude,
      website: r.website,
      domainNormalized: r.domain_normalized,
      mainPhone: r.main_phone,
      genericEmail: r.generic_email,
      status: r.status ?? 'unknown',
      confidence: r.confidence,
      lastSeenAt: r.last_seen_at,
      contacts: (cMap.get(r.id) ?? []).map((c: any) => ({
        fullName: c.full_name,
        role: c.role ?? 'unknown',
        email: c.email,
        emailKind: c.email_kind,
        phone: c.phone,
        phoneKind: c.phone_kind,
        method: c.method ?? 'published',
        verificationStatus: c.verification_status ?? 'unverified',
        confidence: c.confidence,
        source: c.source,
        evidenceUrl: c.evidence_url,
        observedAt: c.observed_at,
      })),
      sources: (sMap.get(r.id) ?? []).map((s: any) => ({
        source: s.source,
        sourceRecordId: s.source_record_id,
        licenseBasis: s.license_basis,
        sourceUrl: s.source_url,
        retrievedAt: s.retrieved_at,
        confidence: s.confidence,
      })),
    }));
  }

  private async searchLegacy(q: LeadSearchQuery) {
    const db = this.open();
    const where: string[] = [`status != 'closed'`];
    const params: any[] = [];
    const trade = normalizeTrade(q.trade);
    if (trade) { where.push('lower(trade) = ?'); params.push(trade); }
    if (q.state) { where.push('upper(state) = ?'); params.push(q.state.trim().toUpperCase()); }
    if (q.zip) { where.push('postal_code = ?'); params.push(q.zip.trim()); }
    if (q.city) { where.push('lower(city) = ?'); params.push(q.city.trim().toLowerCase()); }
    if (q.radiusMi != null && q.lat != null && q.lng != null) {
      const dLat = q.radiusMi / 69;
      const dLng = q.radiusMi / (69 * Math.max(0.2, Math.cos((q.lat * Math.PI) / 180)));
      where.push('latitude BETWEEN ? AND ? AND longitude BETWEEN ? AND ?');
      params.push(q.lat - dLat, q.lat + dLat, q.lng - dLng, q.lng + dLng);
    }
    const rows = db
      .prepare(
        `SELECT * FROM lead_businesses WHERE ${where.join(' AND ')} ORDER BY confidence DESC LIMIT 5000`,
      )
      .all(...params);
    return applySearch(this.hydrateLegacy(rows), q);
  }

  async search(q: LeadSearchQuery) {
    this.open();
    return this.schema === 'live' ? this.searchLive(q) : this.searchLegacy(q);
  }

  async getById(id: string, hint?: { normalizedName?: string | null }) {
    const db = this.open();
    if (this.schema === 'live') {
      if (this.hasGersIndex) {
        const row = db
          .prepare('SELECT * FROM lead_businesses_live WHERE gers_id = ?')
          .get(id);
        return row ? this.mapLiveRow(row) : null;
      }
      const normalized = hint?.normalizedName?.trim();
      if (!normalized) {
        throw indexUnavailable(
          'Lead detail lookup needs the search result name hint until the ' +
            'index build adds a gers_id index. Search again and open the result.',
        );
      }
      const row = db
        .prepare(
          'SELECT * FROM lead_businesses_live WHERE normalized_name = ? AND gers_id = ?',
        )
        .get(normalized, id);
      return row ? this.mapLiveRow(row) : null;
    }
    const row = db.prepare('SELECT * FROM lead_businesses WHERE id = ?').get(id);
    return row ? this.hydrateLegacy([row])[0] : null;
  }

  async resolveCenter(place: { city?: string; state?: string; zip?: string }) {
    const db = this.open();
    if (this.schema === 'live') {
      const where: string[] = ['showable = 1'];
      const params: any[] = [];
      if (place.zip) { where.push('zip5 = ?'); params.push(place.zip.trim()); }
      else {
        if (place.city) {
          const variants = cityVariants(place.city);
          where.push(`city IN (${variants.map(() => '?').join(',')})`);
          params.push(...variants);
        }
        if (place.state) { where.push('state = ?'); params.push(place.state.trim().toUpperCase()); }
        if (!place.city && !place.state) return null;
      }
      const row = db
        .prepare(
          `SELECT AVG(lat) AS lat, AVG(lon) AS lng, COUNT(*) AS n
           FROM lead_businesses_live${this.liveIndexHint({ zip: place.zip, state: place.state, limit: 1, offset: 0 })}
           WHERE ${where.join(' AND ')}`,
        )
        .get(...params);
      return row?.n ? { lat: row.lat, lng: row.lng } : null;
    }
    const rows = db
      .prepare('SELECT * FROM lead_businesses LIMIT 5000')
      .all();
    return centerOf(this.hydrateLegacy(rows), place);
  }
}

const LEGAL_SUFFIXES = new Set([
  'inc', 'llc', 'llp', 'lp', 'corp', 'corporation', 'co', 'company',
  'ltd', 'plc', 'pc', 'pa', 'pllc', 'dba',
]);

/** Mirror of ingestion clean.normalize_name, for lookup hints derived
 *  from a stored business name (e.g. an unlock snapshot). */
export function normalizeBusinessName(name?: string | null): string {
  if (!name) return '';
  const tokens = name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  while (tokens.length && LEGAL_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
  return tokens.join(' ');
}

/** "newark" / "NEWARK" -> ["newark", "Newark"] so exact-match city
 *  filters can use the (state, city) index instead of a NOCASE scan. */
export function cityVariants(city: string): string[] {
  const typed = city.trim();
  const titled = typed
    .toLowerCase()
    .replace(/(^|[\s\-'])([a-z])/g, (_m, sep, ch) => sep + ch.toUpperCase());
  return [...new Set([typed, titled])];
}

function safeJsonArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === 'string') {
    try {
      const p = JSON.parse(v);
      return Array.isArray(p) ? p.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Env-configured store, or null when no isolated index is configured.
 * A configured-but-missing file still returns a store whose reads fail
 * closed with LEAD_INDEX_UNAVAILABLE naming the path — never demo data,
 * never a silent empty result.
 */
export function leadIndexStoreFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): LeadIndexStore | null {
  if (env.LEAD_INDEX_SQLITE_PATH) return new SqliteLeadIndexStore(env.LEAD_INDEX_SQLITE_PATH);
  if (env.LEAD_INDEX_JSONL_PATH) return new JsonlLeadIndexStore(env.LEAD_INDEX_JSONL_PATH);
  return null;
}
