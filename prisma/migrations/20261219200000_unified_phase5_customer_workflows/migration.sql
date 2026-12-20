-- Unified Phase 5: essential customer workflows (estimate → job → invoice).
-- Additive only, idempotent: safe to re-run. Apply in dev via psql
-- (prisma migrate deploy cannot fetch its engine in this VM); real
-- deploys run it normally.
CREATE TABLE IF NOT EXISTS "estimates" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "deal_id" TEXT NOT NULL,
  "contact_id" TEXT,
  "company_id" TEXT,
  "document_id" TEXT,
  "title" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "line_items_json" TEXT NOT NULL DEFAULT '[]',
  "subtotal_cents" INTEGER NOT NULL DEFAULT 0,
  "tax_rate_bps" INTEGER NOT NULL DEFAULT 0,
  "tax_cents" INTEGER NOT NULL DEFAULT 0,
  "total_cents" INTEGER NOT NULL DEFAULT 0,
  "notes" TEXT,
  "public_token_hash" TEXT,
  "sent_at" TIMESTAMP(3),
  "expires_at" TIMESTAMP(3),
  "decided_at" TIMESTAMP(3),
  "decision_name" TEXT,
  "decision_note" TEXT,
  "created_by" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "estimates_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "service_jobs" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "deal_id" TEXT,
  "contact_id" TEXT,
  "company_id" TEXT,
  "estimate_id" TEXT,
  "appointment_id" TEXT,
  "title" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "scheduled_start" TIMESTAMP(3),
  "scheduled_end" TIMESTAMP(3),
  "assignee_ids_json" TEXT NOT NULL DEFAULT '[]',
  "notes" TEXT,
  "completed_at" TIMESTAMP(3),
  "completion_notes" TEXT,
  "created_by" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "service_jobs_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "customer_invoices" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "deal_id" TEXT,
  "contact_id" TEXT,
  "company_id" TEXT,
  "estimate_id" TEXT,
  "job_id" TEXT,
  "document_id" TEXT,
  "title" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "line_items_json" TEXT NOT NULL DEFAULT '[]',
  "subtotal_cents" INTEGER NOT NULL DEFAULT 0,
  "tax_rate_bps" INTEGER NOT NULL DEFAULT 0,
  "tax_cents" INTEGER NOT NULL DEFAULT 0,
  "total_cents" INTEGER NOT NULL DEFAULT 0,
  "amount_paid_cents" INTEGER NOT NULL DEFAULT 0,
  "notes" TEXT,
  "due_date" TIMESTAMP(3),
  "public_token_hash" TEXT,
  "stripe_invoice_id" TEXT,
  "stripe_customer_id" TEXT,
  "hosted_invoice_url" TEXT,
  "invoice_pdf_url" TEXT,
  "sent_at" TIMESTAMP(3),
  "paid_at" TIMESTAMP(3),
  "receipt_sent_at" TIMESTAMP(3),
  "created_by" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_invoices_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "job_id" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "estimates_public_token_hash_key" ON "estimates"("public_token_hash");
CREATE UNIQUE INDEX IF NOT EXISTS "customer_invoices_public_token_hash_key" ON "customer_invoices"("public_token_hash");
CREATE UNIQUE INDEX IF NOT EXISTS "customer_invoices_stripe_invoice_id_key" ON "customer_invoices"("stripe_invoice_id");
CREATE INDEX IF NOT EXISTS "estimates_workspace_id_deal_id_idx" ON "estimates"("workspace_id", "deal_id");
CREATE INDEX IF NOT EXISTS "estimates_workspace_id_contact_id_idx" ON "estimates"("workspace_id", "contact_id");
CREATE INDEX IF NOT EXISTS "estimates_workspace_id_status_idx" ON "estimates"("workspace_id", "status");
CREATE INDEX IF NOT EXISTS "service_jobs_workspace_id_deal_id_idx" ON "service_jobs"("workspace_id", "deal_id");
CREATE INDEX IF NOT EXISTS "service_jobs_workspace_id_contact_id_idx" ON "service_jobs"("workspace_id", "contact_id");
CREATE INDEX IF NOT EXISTS "service_jobs_workspace_id_status_idx" ON "service_jobs"("workspace_id", "status");
CREATE INDEX IF NOT EXISTS "customer_invoices_workspace_id_deal_id_idx" ON "customer_invoices"("workspace_id", "deal_id");
CREATE INDEX IF NOT EXISTS "customer_invoices_workspace_id_contact_id_idx" ON "customer_invoices"("workspace_id", "contact_id");
CREATE INDEX IF NOT EXISTS "customer_invoices_workspace_id_status_idx" ON "customer_invoices"("workspace_id", "status");
CREATE INDEX IF NOT EXISTS "tasks_workspace_id_job_id_idx" ON "tasks"("workspace_id", "job_id");

DO $$ BEGIN
  ALTER TABLE "estimates" ADD CONSTRAINT "estimates_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "estimates" ADD CONSTRAINT "estimates_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "estimates" ADD CONSTRAINT "estimates_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "estimates" ADD CONSTRAINT "estimates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "estimates" ADD CONSTRAINT "estimates_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "crm_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "service_jobs" ADD CONSTRAINT "service_jobs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "service_jobs" ADD CONSTRAINT "service_jobs_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deals"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "service_jobs" ADD CONSTRAINT "service_jobs_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "service_jobs" ADD CONSTRAINT "service_jobs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "service_jobs" ADD CONSTRAINT "service_jobs_estimate_id_fkey" FOREIGN KEY ("estimate_id") REFERENCES "estimates"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "service_jobs" ADD CONSTRAINT "service_jobs_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "customer_invoices" ADD CONSTRAINT "customer_invoices_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "customer_invoices" ADD CONSTRAINT "customer_invoices_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deals"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "customer_invoices" ADD CONSTRAINT "customer_invoices_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "customer_invoices" ADD CONSTRAINT "customer_invoices_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "customer_invoices" ADD CONSTRAINT "customer_invoices_estimate_id_fkey" FOREIGN KEY ("estimate_id") REFERENCES "estimates"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "customer_invoices" ADD CONSTRAINT "customer_invoices_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "service_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "customer_invoices" ADD CONSTRAINT "customer_invoices_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "crm_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "tasks" ADD CONSTRAINT "tasks_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "service_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
