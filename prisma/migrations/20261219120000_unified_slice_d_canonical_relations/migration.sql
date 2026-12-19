-- Unified Slice D: canonical relations (all nullable, ON DELETE SET NULL).
-- Idempotent: safe to re-run. Apply in dev via psql (prisma migrate deploy
-- cannot fetch its engine in this VM); real deploys run it normally.
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "appointment_id" TEXT;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "deal_id" TEXT;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "company_id" TEXT;
ALTER TABLE "crm_documents" ADD COLUMN IF NOT EXISTS "contact_id" TEXT;
ALTER TABLE "crm_documents" ADD COLUMN IF NOT EXISTS "company_id" TEXT;
ALTER TABLE "crm_documents" ADD COLUMN IF NOT EXISTS "deal_id" TEXT;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_appointment_id_fkey') THEN
    ALTER TABLE "tasks" ADD CONSTRAINT "tasks_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'appointments_deal_id_fkey') THEN
    ALTER TABLE "appointments" ADD CONSTRAINT "appointments_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deals"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'appointments_company_id_fkey') THEN
    ALTER TABLE "appointments" ADD CONSTRAINT "appointments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_documents_contact_id_fkey') THEN
    ALTER TABLE "crm_documents" ADD CONSTRAINT "crm_documents_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_documents_company_id_fkey') THEN
    ALTER TABLE "crm_documents" ADD CONSTRAINT "crm_documents_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_documents_deal_id_fkey') THEN
    ALTER TABLE "crm_documents" ADD CONSTRAINT "crm_documents_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deals"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "tasks_workspace_id_appointment_id_idx" ON "tasks"("workspace_id", "appointment_id");
CREATE INDEX IF NOT EXISTS "appointments_workspace_id_deal_id_idx" ON "appointments"("workspace_id", "deal_id");
CREATE INDEX IF NOT EXISTS "appointments_workspace_id_company_id_idx" ON "appointments"("workspace_id", "company_id");
CREATE INDEX IF NOT EXISTS "crm_documents_workspace_id_contact_id_idx" ON "crm_documents"("workspace_id", "contact_id");
CREATE INDEX IF NOT EXISTS "crm_documents_workspace_id_company_id_idx" ON "crm_documents"("workspace_id", "company_id");
CREATE INDEX IF NOT EXISTS "crm_documents_workspace_id_deal_id_idx" ON "crm_documents"("workspace_id", "deal_id");
