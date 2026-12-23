-- Customer billing payment routing (Stripe Connect), 2026-12-23.
-- Additive + idempotent. Customer invoice money must settle on the
-- workspace's own connected account, never the Stone platform account.
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "stripe_connect_account_id" TEXT;
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "stripe_connect_charges_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "stripe_connect_payouts_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "stripe_connect_details_submitted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "stripe_connect_onboarded_at" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "workspaces_stripe_connect_account_id_key"
  ON "workspaces" ("stripe_connect_account_id");
ALTER TABLE "customer_invoices" ADD COLUMN IF NOT EXISTS "stripe_account_id" TEXT;
