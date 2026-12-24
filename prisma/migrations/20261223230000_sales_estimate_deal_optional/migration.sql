-- Sales schema/API decoupling (Step 5A), 2026-12-23.
-- Additive + idempotent: safe to run twice, safe on a DB where the
-- Phase 5 tables were built directly from schema (rebuild-dev-db).
-- Estimate.dealId becomes optional (contact/company/standalone
-- estimates); deleting a deal now SET NULLs instead of cascading,
-- matching ServiceJob/CustomerInvoice. List indexes for the Sales
-- search/filter/sort API. No backfill: existing rows keep their deal.

ALTER TABLE "estimates" ALTER COLUMN "deal_id" DROP NOT NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'estimates_deal_id_fkey'
      AND conrelid = '"estimates"'::regclass
  ) THEN
    ALTER TABLE "estimates" DROP CONSTRAINT "estimates_deal_id_fkey";
  END IF;
  ALTER TABLE "estimates"
    ADD CONSTRAINT "estimates_deal_id_fkey"
    FOREIGN KEY ("deal_id") REFERENCES "deals"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
END $$;

CREATE INDEX IF NOT EXISTS "estimates_workspace_id_company_id_idx"
  ON "estimates" ("workspace_id", "company_id");
CREATE INDEX IF NOT EXISTS "estimates_workspace_id_status_expires_at_idx"
  ON "estimates" ("workspace_id", "status", "expires_at");
CREATE INDEX IF NOT EXISTS "service_jobs_workspace_id_company_id_idx"
  ON "service_jobs" ("workspace_id", "company_id");
CREATE INDEX IF NOT EXISTS "service_jobs_workspace_id_status_scheduled_start_idx"
  ON "service_jobs" ("workspace_id", "status", "scheduled_start");
CREATE INDEX IF NOT EXISTS "customer_invoices_workspace_id_company_id_idx"
  ON "customer_invoices" ("workspace_id", "company_id");
CREATE INDEX IF NOT EXISTS "customer_invoices_workspace_id_status_due_date_idx"
  ON "customer_invoices" ("workspace_id", "status", "due_date");
