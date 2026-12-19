-- Unified Slice F: canonical workspace config (timezone + business hours on
-- Workspace) and notification producer dedupe key. All nullable/additive.
-- Idempotent: safe to re-run. Apply in dev via psql (prisma migrate deploy
-- cannot fetch its engine in this VM); real deploys run it normally.
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "timezone" TEXT;
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "business_hours_json" TEXT;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "dedupe_key" TEXT;
CREATE INDEX IF NOT EXISTS "notifications_workspace_id_dedupe_key_created_at_idx"
  ON "notifications" ("workspace_id", "dedupe_key", "created_at");
