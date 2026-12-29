-- Lead Database MVP workspace state (2026-12-29) — DO NOT APPLY TO PRODUCTION
-- without Jack's explicit approval. Feature flag LEAD_DATABASE_ENABLED is OFF
-- by default and routes fail closed (410) while off.
--
-- Isolated storage: lead business/contact/provenance data lives in a local
-- DuckDB/Parquet/SQLite file store, NOT in this database. There are no
-- lead_businesses / lead_contacts tables here by design. lead_unlocks.
-- business_id is an external id into that file store (plain TEXT, no FK).
-- Paid enrichment providers are mocked and blocked by default; this
-- migration creates no provider account, key, or spend.
--
-- Additive + idempotent: safe to run twice, safe on a DB built directly
-- from schema (rebuild-dev-db).

CREATE TABLE IF NOT EXISTS "lead_suppressions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT,
    "kind" TEXT NOT NULL,
    "value_hash" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT 'opt_out',
    "source" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_suppressions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "lead_suppressions_workspace_id_kind_value_hash_key"
    ON "lead_suppressions" ("workspace_id", "kind", "value_hash");
CREATE INDEX IF NOT EXISTS "lead_suppressions_kind_value_hash_idx"
    ON "lead_suppressions" ("kind", "value_hash");

CREATE TABLE IF NOT EXISTS "lead_credit_wallets" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_credit_wallets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "lead_credit_wallets_workspace_id_key"
    ON "lead_credit_wallets" ("workspace_id");

CREATE TABLE IF NOT EXISTS "lead_credit_ledger" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "unlock_id" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_credit_ledger_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "lead_credit_ledger_idempotency_key_key"
    ON "lead_credit_ledger" ("idempotency_key");
CREATE INDEX IF NOT EXISTS "lead_credit_ledger_workspace_id_created_at_idx"
    ON "lead_credit_ledger" ("workspace_id", "created_at");

CREATE TABLE IF NOT EXISTS "lead_unlocks" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "unlock_kind" TEXT NOT NULL DEFAULT 'email',
    "status" TEXT NOT NULL DEFAULT 'active',
    "credits_charged" INTEGER NOT NULL DEFAULT 0,
    "idempotency_key" TEXT NOT NULL,
    "snapshot_json" TEXT,
    "contact_id" TEXT,
    "company_id" TEXT,
    "unlocked_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_unlocks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "lead_unlocks_idempotency_key_key"
    ON "lead_unlocks" ("idempotency_key");
CREATE UNIQUE INDEX IF NOT EXISTS "lead_unlocks_workspace_id_business_id_unlock_kind_key"
    ON "lead_unlocks" ("workspace_id", "business_id", "unlock_kind");
CREATE INDEX IF NOT EXISTS "lead_unlocks_workspace_id_created_at_idx"
    ON "lead_unlocks" ("workspace_id", "created_at");

CREATE TABLE IF NOT EXISTS "lead_provider_runs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT,
    "unlock_id" TEXT,
    "provider" TEXT NOT NULL,
    "paid" BOOLEAN NOT NULL DEFAULT false,
    "field_requested" TEXT NOT NULL,
    "found" BOOLEAN NOT NULL DEFAULT false,
    "blocked" BOOLEAN NOT NULL DEFAULT false,
    "block_reason" TEXT,
    "cost_cents_est" INTEGER NOT NULL DEFAULT 0,
    "error_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_provider_runs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "lead_provider_runs_created_at_idx"
    ON "lead_provider_runs" ("created_at");
CREATE INDEX IF NOT EXISTS "lead_provider_runs_workspace_id_created_at_idx"
    ON "lead_provider_runs" ("workspace_id", "created_at");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_suppressions_workspace_id_fkey') THEN
    ALTER TABLE "lead_suppressions" ADD CONSTRAINT "lead_suppressions_workspace_id_fkey"
      FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_credit_wallets_workspace_id_fkey') THEN
    ALTER TABLE "lead_credit_wallets" ADD CONSTRAINT "lead_credit_wallets_workspace_id_fkey"
      FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_credit_ledger_workspace_id_fkey') THEN
    ALTER TABLE "lead_credit_ledger" ADD CONSTRAINT "lead_credit_ledger_workspace_id_fkey"
      FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_unlocks_workspace_id_fkey') THEN
    ALTER TABLE "lead_unlocks" ADD CONSTRAINT "lead_unlocks_workspace_id_fkey"
      FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_unlocks_contact_id_fkey') THEN
    ALTER TABLE "lead_unlocks" ADD CONSTRAINT "lead_unlocks_contact_id_fkey"
      FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_unlocks_company_id_fkey') THEN
    ALTER TABLE "lead_unlocks" ADD CONSTRAINT "lead_unlocks_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_provider_runs_workspace_id_fkey') THEN
    ALTER TABLE "lead_provider_runs" ADD CONSTRAINT "lead_provider_runs_workspace_id_fkey"
      FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
