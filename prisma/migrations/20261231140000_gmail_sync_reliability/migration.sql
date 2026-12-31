-- Gmail sync reliability (Jack, 2026-12-31: "still not showing all my
-- emails"). Idempotent; safe to re-run (re-running only re-triggers
-- the deduped re-scan in step 3).
--
-- Root cause this fixes: a backfill killed mid-run (deploy rollover)
-- left gmail_sync_status = 'syncing' forever — every later claim
-- failed, backfill never retried, and live polling returned early
-- behind the stuck claim. The old scan also silently capped at the
-- newest 200 messages of 30 days.
--
-- 1. Claim timestamp so a 'syncing' claim expires and is reclaimable.
ALTER TABLE "channel_connections"
  ADD COLUMN IF NOT EXISTS "gmail_sync_started_at" TIMESTAMP(3);

-- 2. Cap continuation state: more-available flag + date cursor the
--    next chunk (up to 2,000 messages of the last 90 days per run)
--    resumes before, instead of silently dropping older mail.
ALTER TABLE "channel_connections"
  ADD COLUMN IF NOT EXISTS "gmail_backfill_more_available" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "channel_connections"
  ADD COLUMN IF NOT EXISTS "gmail_backfill_cursor_at" TIMESTAMP(3);

-- 3. Unstick + re-scan existing Gmail connections: clear any stuck
--    'syncing' claim and the backfill marker so the next poll (the
--    server now also polls once on boot) re-scans the full last
--    90 days, externalId-deduped — already-imported mail is skipped,
--    mail past the old 200/30-day cap comes in, nothing duplicates.
UPDATE "channel_connections"
  SET "gmail_sync_status" = 'idle',
      "gmail_sync_started_at" = NULL,
      "gmail_backfill_completed_at" = NULL,
      "gmail_backfill_more_available" = false,
      "gmail_backfill_cursor_at" = NULL
  WHERE "provider" = 'gmail';
