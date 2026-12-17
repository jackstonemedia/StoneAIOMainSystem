-- Phase 2 Slice 3: Today/Home + onboarding first win + feedback.
-- Idempotent: safe to apply on a DB that already has the columns/table.
-- Applied in dev via psql (prisma migrate deploy fails in the VM); the file
-- stays in the repo for real deploys.
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "business_type" TEXT;
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "onboarding_progress_json" TEXT;
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "onboarding_skipped_at" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "feedback_items" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "contact_id" TEXT,
    "company_id" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'feedback',
    "body" TEXT NOT NULL,
    "page_url" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "source" TEXT NOT NULL DEFAULT 'in_app',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feedback_items_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "feedback_items_workspace_id_created_at_idx" ON "feedback_items"("workspace_id", "created_at");
CREATE INDEX IF NOT EXISTS "feedback_items_contact_id_idx" ON "feedback_items"("contact_id");
CREATE INDEX IF NOT EXISTS "feedback_items_company_id_idx" ON "feedback_items"("company_id");
DO $$ BEGIN
  ALTER TABLE "feedback_items" ADD CONSTRAINT "feedback_items_workspace_id_fkey"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "feedback_items" ADD CONSTRAINT "feedback_items_contact_id_fkey"
    FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "feedback_items" ADD CONSTRAINT "feedback_items_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
