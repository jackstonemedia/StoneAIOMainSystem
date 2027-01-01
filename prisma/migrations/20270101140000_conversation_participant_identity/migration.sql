-- No auto-contacts from email (Jack, 2027-01-01): inbound Gmail no
-- longer creates CRM contacts for unknown senders. The counterparty
-- name/email lives on the conversation until manually added/linked.
-- Additive + idempotent.
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "participant_name" TEXT;
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "participant_email" TEXT;
