-- One-time Gmail inbox backfill state (idempotent).
ALTER TABLE "channel_connections" ADD COLUMN IF NOT EXISTS "gmail_backfill_completed_at" TIMESTAMP(3);
ALTER TABLE "channel_connections" ADD COLUMN IF NOT EXISTS "gmail_backfill_imported" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "channel_connections" ADD COLUMN IF NOT EXISTS "gmail_sync_status" TEXT;
ALTER TABLE "channel_connections" ADD COLUMN IF NOT EXISTS "gmail_sync_error" TEXT;
