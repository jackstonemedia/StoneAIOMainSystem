-- Phase 2 Slice 4: timeline lookup indexes. Idempotent — safe to re-run
-- (applied via psql in dev; prisma migrate deploy fails in this VM).
CREATE INDEX IF NOT EXISTS "contact_events_contact_id_created_at_idx" ON "contact_events" ("contact_id", "created_at");
CREATE INDEX IF NOT EXISTS "company_events_company_id_created_at_idx" ON "company_events" ("company_id", "created_at");
CREATE INDEX IF NOT EXISTS "conversations_contact_id_idx" ON "conversations" ("contact_id");
CREATE INDEX IF NOT EXISTS "conversations_workspace_id_contact_id_idx" ON "conversations" ("workspace_id", "contact_id");
CREATE INDEX IF NOT EXISTS "appointments_contact_id_start_time_idx" ON "appointments" ("contact_id", "start_time");
CREATE INDEX IF NOT EXISTS "tasks_workspace_id_contact_id_idx" ON "tasks" ("workspace_id", "contact_id");
CREATE INDEX IF NOT EXISTS "tasks_workspace_id_company_id_idx" ON "tasks" ("workspace_id", "company_id");
CREATE INDEX IF NOT EXISTS "tasks_workspace_id_deal_id_idx" ON "tasks" ("workspace_id", "deal_id");
CREATE INDEX IF NOT EXISTS "deals_workspace_id_contact_id_idx" ON "deals" ("workspace_id", "contact_id");
CREATE INDEX IF NOT EXISTS "deals_workspace_id_company_id_idx" ON "deals" ("workspace_id", "company_id");
CREATE INDEX IF NOT EXISTS "inbox_conversations_workspace_id_crm_contact_id_idx" ON "inbox_conversations" ("workspace_id", "crm_contact_id");
CREATE INDEX IF NOT EXISTS "activities_workspace_id_contact_id_idx" ON "activities" ("workspace_id", "contact_id");
CREATE INDEX IF NOT EXISTS "activities_workspace_id_company_id_idx" ON "activities" ("workspace_id", "company_id");
CREATE INDEX IF NOT EXISTS "activities_workspace_id_deal_id_idx" ON "activities" ("workspace_id", "deal_id");
