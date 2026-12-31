-- All-mail by default (Jack, 2026-12-31: "all mail comes through for
-- now"). Idempotent; safe to re-run (re-running only re-triggers the
-- deduped re-scan below).
--
-- 1. New connections default allow_cold_inbound = true.
ALTER TABLE "channel_connections"
  ALTER COLUMN "allow_cold_inbound" SET DEFAULT true;

-- 2. Existing Gmail connections flip to all-mail without the owner
--    touching settings. The per-account toggle can turn it back off.
UPDATE "channel_connections"
  SET "allow_cold_inbound" = true
  WHERE "provider" = 'gmail' AND "allow_cold_inbound" = false;

-- 3. One-time re-scan: mail filtered out of the first backfill
--    (promo/social/updates/forums, list, automated, cold) must now
--    come in on the next poll. Clearing the backfill marker makes the
--    poller re-run the claim-guarded, externalId-deduped backfill
--    (last 30 days, cap 200) — already-imported mail is skipped as
--    duplicates, so nothing double-imports.
UPDATE "channel_connections"
  SET "gmail_backfill_completed_at" = NULL
  WHERE "provider" = 'gmail' AND "gmail_backfill_completed_at" IS NOT NULL;
