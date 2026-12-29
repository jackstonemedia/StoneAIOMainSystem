/**
 * Isolated lead-index query layer — SEPARATE STORAGE, by Jack's direction.
 *
 * Lead business data (the ~21M-row US index, owner claims, provenance)
 * lives in a local file store — DuckDB/Parquet/SQLite — and is NEVER loaded
 * into production Postgres/Railway and never joined against Stone tables.
 * This module is the only read path. Workspace state (credits, unlocks,
 * suppression) lives in the Stone DB; the two meet only via the external
 * `businessId` string stored on LeadUnlock.
 *
 * Adapters shipped (zero new dependencies, zero spend):
 *   - SqliteLeadIndexStore — node:sqlite, opened READ-ONLY. Point
 *     LEAD_INDEX_SQLITE_PATH at a local .db built by the ingestion stream
 *     (tables: lead_businesses, lead_contacts, lead_business_sources,
 *     snake_case columns matching LeadBusinessRecord below).
 *   - JsonlLeadIndexStore — LEAD_INDEX_JSONL_PATH, one LeadBusinessRecord
 *     JSON object per line (sample/dev sets, tests).
 *   - InMemoryLeadIndexStore — tests.
 * A DuckDB/Parquet adapter implements the same LeadIndexStore interface;
 * it is not bundled because adding a native dependency is a separate
 * decision — the interface is the contract, not the engine.
 *
 * No env path configured => no store => search/unlock answer
 * LEAD_INDEX_UNAVAILABLE honestly instead of fabricating results.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';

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
  source: string; // overture|registry|license_board|website|claimed|mock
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
  limit: number;
  offset: number;
}

export interface LeadIndexStore {
  readonly kind: string;
  search(query: LeadSearchQuery): Promise<{ rows: LeadBusinessRecord[]; total: number }>;
  getById(id: string): Promise<LeadBusinessRecord | null>;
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

/** Shared filter/sort/page so every adapter returns identical semantics. */
export function applySearch(
  records: LeadBusinessRecord[],
  q: LeadSearchQuery,
): { rows: LeadBusinessRecord[]; total: number } {
  const trade = q.trade?.trim().toLowerCase();
  const city = q.city?.trim().toLowerCase();
  const state = q.state?.trim().toUpperCase();
  const zip = q.zip?.trim();
  const filtered = records.filter((r) => {
    if (r.status === 'closed') return false;
    if (trade && String(r.trade ?? '').toLowerCase() !== trade) return false;
    if (city && String(r.city ?? '').toLowerCase() !== city) return false;
    if (state && String(r.state ?? '').toUpperCase() !== state) return false;
    if (zip && String(r.postalCode ?? '') !== zip) return false;
    if (q.radiusMi != null && q.lat != null && q.lng != null) {
      if (r.latitude == null || r.longitude == null) return false;
      if (haversineMi(q.lat, q.lng, r.latitude, r.longitude) > q.radiusMi) return false;
    }
    return true;
  });
  filtered.sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
  return { rows: filtered.slice(q.offset, q.offset + q.limit), total: filtered.length };
}

export class InMemoryLeadIndexStore implements LeadIndexStore {
  readonly kind = 'memory';
  constructor(private records: LeadBusinessRecord[]) {}
  async search(q: LeadSearchQuery) {
    return applySearch(this.records, q);
  }
  async getById(id: string) {
    return this.records.find((r) => r.id === id) ?? null;
  }
}

export class JsonlLeadIndexStore implements LeadIndexStore {
  readonly kind = 'jsonl';
  private cache: { mtimeMs: number; records: LeadBusinessRecord[] } | null = null;
  constructor(private path: string) {}
  private load(): LeadBusinessRecord[] {
    const stat = fs.statSync(this.path);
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
    return applySearch(this.load(), q);
  }
  async getById(id: string) {
    return this.load().find((r) => r.id === id) ?? null;
  }
}

/**
 * Read-only SQLite adapter (node:sqlite — no dependency, no server, no
 * Railway). SQL prefilters trade/state/zip/bounding-box; applySearch then
 * enforces exact semantics (city, haversine radius) identically to the
 * other adapters. Candidate cap keeps a national file from being scanned
 * into memory on an unfiltered query.
 */
export class SqliteLeadIndexStore implements LeadIndexStore {
  readonly kind = 'sqlite';
  private db: any;
  constructor(private path: string) {}
  private open(): any {
    if (!this.db) {
      // Lazy require so non-SQLite deployments never load the module.
      const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
      this.db = new DatabaseSync(this.path, { readOnly: true });
    }
    return this.db;
  }
  private hydrate(rows: any[]): LeadBusinessRecord[] {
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
  async search(q: LeadSearchQuery) {
    const db = this.open();
    const where: string[] = [`status != 'closed'`];
    const params: any[] = [];
    if (q.trade) { where.push('lower(trade) = ?'); params.push(q.trade.trim().toLowerCase()); }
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
    return applySearch(this.hydrate(rows), q);
  }
  async getById(id: string) {
    const db = this.open();
    const row = db.prepare('SELECT * FROM lead_businesses WHERE id = ?').get(id);
    return row ? this.hydrate([row])[0] : null;
  }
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

/** Env-configured store, or null when no isolated index is configured. */
export function leadIndexStoreFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): LeadIndexStore | null {
  if (env.LEAD_INDEX_SQLITE_PATH) return new SqliteLeadIndexStore(env.LEAD_INDEX_SQLITE_PATH);
  if (env.LEAD_INDEX_JSONL_PATH) return new JsonlLeadIndexStore(env.LEAD_INDEX_JSONL_PATH);
  return null;
}
