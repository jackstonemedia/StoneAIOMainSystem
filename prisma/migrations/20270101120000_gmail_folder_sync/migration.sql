-- Gmail folder sync (2027-01-01): Sent/Starred/Drafts/Spam/Trash now
-- import alongside INBOX. Reset the backfill marker on Gmail
-- connections so the poller rescans the 90-day window once (deduped;
-- already-imported mail only refreshes folder flags).
UPDATE "channel_connections"
SET "gmail_backfill_completed_at" = NULL,
    "gmail_backfill_cursor_at" = NULL,
    "gmail_backfill_more_available" = false
WHERE "provider" = 'gmail';
