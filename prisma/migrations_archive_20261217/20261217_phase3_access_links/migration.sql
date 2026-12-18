-- Phase 3 Slice 1: access links, workspace access grants, audit trail.
-- Idempotent: safe to apply on a DB that already has the tables.
-- Applied in dev via psql (prisma migrate deploy fails in the VM); the file
-- stays in the repo for real deploys.
-- Raw access tokens are never stored: access_links.token_hash is sha256 only.

CREATE TABLE IF NOT EXISTS "access_links" (
    "id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "label" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "feature_plan" TEXT NOT NULL DEFAULT 'complete',
    "duration_days" INTEGER NOT NULL DEFAULT 30,
    "ai_token_cap" INTEGER NOT NULL DEFAULT 2500000,
    "max_redemptions" INTEGER NOT NULL DEFAULT 1,
    "redemption_count" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3),
    "allowed_email" TEXT,
    "allowed_domain" TEXT,
    "allow_owner_multiple" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "access_links_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "access_links_token_hash_key" ON "access_links"("token_hash");
CREATE INDEX IF NOT EXISTS "access_links_status_created_at_idx" ON "access_links"("status", "created_at");

CREATE TABLE IF NOT EXISTS "workspace_access_grants" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "access_link_id" TEXT,
    "owner_id" TEXT NOT NULL,
    "feature_plan" TEXT NOT NULL DEFAULT 'complete',
    "ai_token_cap" INTEGER NOT NULL DEFAULT 2500000,
    "status" TEXT NOT NULL DEFAULT 'active',
    "starts_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "extended_days" INTEGER NOT NULL DEFAULT 0,
    "converted_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workspace_access_grants_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "workspace_access_grants_workspace_id_status_idx" ON "workspace_access_grants"("workspace_id", "status");
CREATE INDEX IF NOT EXISTS "workspace_access_grants_owner_id_status_idx" ON "workspace_access_grants"("owner_id", "status");
CREATE INDEX IF NOT EXISTS "workspace_access_grants_status_ends_at_idx" ON "workspace_access_grants"("status", "ends_at");
DO $$ BEGIN
  ALTER TABLE "workspace_access_grants" ADD CONSTRAINT "workspace_access_grants_workspace_id_fkey"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "workspace_access_grants" ADD CONSTRAINT "workspace_access_grants_access_link_id_fkey"
    FOREIGN KEY ("access_link_id") REFERENCES "access_links"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "access_audit_events" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT,
    "access_link_id" TEXT,
    "grant_id" TEXT,
    "actor_id" TEXT,
    "event_type" TEXT NOT NULL,
    "reason" TEXT,
    "metadata_json" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "access_audit_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "access_audit_events_workspace_id_created_at_idx" ON "access_audit_events"("workspace_id", "created_at");
CREATE INDEX IF NOT EXISTS "access_audit_events_access_link_id_created_at_idx" ON "access_audit_events"("access_link_id", "created_at");
CREATE INDEX IF NOT EXISTS "access_audit_events_grant_id_created_at_idx" ON "access_audit_events"("grant_id", "created_at");
CREATE INDEX IF NOT EXISTS "access_audit_events_created_at_idx" ON "access_audit_events"("created_at");
DO $$ BEGIN
  ALTER TABLE "access_audit_events" ADD CONSTRAINT "access_audit_events_workspace_id_fkey"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "access_audit_events" ADD CONSTRAINT "access_audit_events_access_link_id_fkey"
    FOREIGN KEY ("access_link_id") REFERENCES "access_links"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "access_audit_events" ADD CONSTRAINT "access_audit_events_grant_id_fkey"
    FOREIGN KEY ("grant_id") REFERENCES "workspace_access_grants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
