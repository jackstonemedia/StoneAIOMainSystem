-- Stone AIO lead index: FUTURE hosted-Postgres migration target.
-- NOT applied anywhere. Current architecture is isolated local files
-- (Parquet + SQLite + DuckDB); see docs/lead-database-ingestion.md.
-- This DDL exists so the migration path is concrete when Jack approves
-- hosted storage. It must run in a SEPARATE database from the app OLTP
-- (monthly 21M-row reloads must never contend with billing/inbox).

CREATE TABLE IF NOT EXISTS lead_businesses_live (
  gers_id          text,
  name             text,
  normalized_name  text,
  category         text,
  basic_category   text,
  trade            text,
  trade_source     text,  -- taxonomy_primary|taxonomy_alternate|name_signal|excluded|unmapped
  trade_candidate  boolean NOT NULL DEFAULT false,
  address          text,
  city             text,
  state            text,
  state_valid      boolean NOT NULL DEFAULT false,
  zip5             text,
  zip4             text,
  lat              double precision,
  lon              double precision,
  geohash6         text,
  phone            text,
  phone_valid      boolean NOT NULL DEFAULT false,
  website          text,
  domain           text,
  email            text,
  email_generic    boolean NOT NULL DEFAULT false,
  email_freemail   boolean NOT NULL DEFAULT false,
  confidence       real,
  operating_status text,
  quality_tier     text,  -- A|B|C (C stored, hidden from search)
  showable         boolean NOT NULL DEFAULT false,
  sources          text,  -- per-record provider + license (provenance)
  release          text NOT NULL,
  dedupe_key       text,
  merged_count     integer NOT NULL DEFAULT 0,
  merged_gers_ids  text
);

-- Monthly refresh: build staging beside live, gate, swap, keep prev.
-- CREATE TABLE lead_businesses_staging (LIKE lead_businesses_live);
-- COPY lead_businesses_staging FROM 'businesses.csv' CSV HEADER;
-- ... create indexes on staging (below, staging names) ...
-- BEGIN;
--   DROP TABLE IF EXISTS lead_businesses_prev;
--   ALTER TABLE lead_businesses_live RENAME TO lead_businesses_prev;
--   ALTER TABLE lead_businesses_staging RENAME TO lead_businesses_live;
-- COMMIT;
-- Rollback: same rename dance swapping prev back (see load_sqlite.py).

CREATE INDEX IF NOT EXISTS idx_lead_live_trade_state
  ON lead_businesses_live (trade, state) WHERE showable;
CREATE INDEX IF NOT EXISTS idx_lead_live_state_city
  ON lead_businesses_live (state, city) WHERE showable;
CREATE INDEX IF NOT EXISTS idx_lead_live_geohash6
  ON lead_businesses_live (geohash6);
CREATE INDEX IF NOT EXISTS idx_lead_live_phone
  ON lead_businesses_live (phone);
CREATE INDEX IF NOT EXISTS idx_lead_live_domain
  ON lead_businesses_live (domain);
CREATE INDEX IF NOT EXISTS idx_lead_live_gers_id
  ON lead_businesses_live (gers_id);

-- Fuzzy name search needs pg_trgm (extension approval on hosted PG):
-- CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- CREATE INDEX idx_lead_live_name_trgm
--   ON lead_businesses_live USING gin (normalized_name gin_trgm_ops);

CREATE TABLE IF NOT EXISTS lead_ingest_runs (
  run_id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  release      text,
  started_at   timestamptz,
  finished_at  timestamptz,
  input_rows   bigint,
  loaded_rows  bigint,
  verdict      text,  -- pass|warn|fail (fail = no swap)
  report_json  jsonb
);
