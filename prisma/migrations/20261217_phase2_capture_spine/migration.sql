-- Phase 2 Slice 1: Lead Capture spine (CaptureSource + CaptureEvent).
-- Idempotent: safe to apply on a DB that already has the tables/columns.
-- Applied in dev via psql (prisma migrate deploy fails in the VM); the file
-- stays in the repo for real deploys.
CREATE TABLE IF NOT EXISTS "capture_sources" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "public_key" TEXT NOT NULL,
  "secret_hash" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "tag" TEXT,
  "create_task" BOOLEAN NOT NULL DEFAULT true,
  "task_due_hours" INTEGER NOT NULL DEFAULT 24,
  "allowed_origins_json" TEXT NOT NULL DEFAULT '[]',
  "slug" TEXT,
  "timezone" TEXT NOT NULL DEFAULT 'America/Los_Angeles',
  "booking_title" TEXT,
  "booking_description" TEXT,
  "hours_json" TEXT NOT NULL DEFAULT '{"days":[1,2,3,4,5],"startHour":9,"endHour":17}',
  "durations_json" TEXT NOT NULL DEFAULT '[15,30,45,60]',
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "capture_sources_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "capture_sources_public_key_key" ON "capture_sources"("public_key");
CREATE UNIQUE INDEX IF NOT EXISTS "capture_sources_slug_key" ON "capture_sources"("slug");
CREATE INDEX IF NOT EXISTS "capture_sources_workspace_id_kind_idx" ON "capture_sources"("workspace_id", "kind");

CREATE TABLE IF NOT EXISTS "capture_events" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "capture_source_id" TEXT,
  "contact_id" TEXT,
  "task_id" TEXT,
  "kind" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'accepted',
  "dedupe_key" TEXT,
  "identity_key" TEXT,
  "utm_json" TEXT,
  "referrer" TEXT,
  "metadata_json" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "capture_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "capture_events_dedupe_key_key" ON "capture_events"("dedupe_key");
CREATE INDEX IF NOT EXISTS "capture_events_workspace_id_created_at_idx" ON "capture_events"("workspace_id", "created_at");
CREATE INDEX IF NOT EXISTS "capture_events_capture_source_id_status_idx" ON "capture_events"("capture_source_id", "status");
CREATE INDEX IF NOT EXISTS "capture_events_identity_key_created_at_idx" ON "capture_events"("identity_key", "created_at");

ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "capture_source_id" TEXT;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "capture_event_id" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "appointments_capture_event_id_key" ON "appointments"("capture_event_id");
CREATE INDEX IF NOT EXISTS "appointments_workspace_id_start_time_idx" ON "appointments"("workspace_id", "start_time");

-- Foreign keys (guarded so re-running is a no-op). Postgres has no
-- ADD CONSTRAINT IF NOT EXISTS, so check pg_constraint first.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'capture_sources_workspace_id_fkey') THEN
    ALTER TABLE "capture_sources" ADD CONSTRAINT "capture_sources_workspace_id_fkey"
      FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'capture_events_workspace_id_fkey') THEN
    ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_workspace_id_fkey"
      FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'capture_events_capture_source_id_fkey') THEN
    ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_capture_source_id_fkey"
      FOREIGN KEY ("capture_source_id") REFERENCES "capture_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'capture_events_contact_id_fkey') THEN
    ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_contact_id_fkey"
      FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'capture_events_task_id_fkey') THEN
    ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_task_id_fkey"
      FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'appointments_capture_source_id_fkey') THEN
    ALTER TABLE "appointments" ADD CONSTRAINT "appointments_capture_source_id_fkey"
      FOREIGN KEY ("capture_source_id") REFERENCES "capture_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'appointments_capture_event_id_fkey') THEN
    ALTER TABLE "appointments" ADD CONSTRAINT "appointments_capture_event_id_fkey"
      FOREIGN KEY ("capture_event_id") REFERENCES "capture_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
