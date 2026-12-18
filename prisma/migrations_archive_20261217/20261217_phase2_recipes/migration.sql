-- Phase 2 Slice 2: Recipes + automations honesty.
-- Idempotent: safe to apply on a DB that already has the values/column.
-- Applied in dev via psql (prisma migrate deploy fails in the VM); the file
-- stays in the repo for real deploys.
ALTER TYPE "AutomationTriggerType" ADD VALUE IF NOT EXISTS 'APPOINTMENT_REMINDER';
ALTER TYPE "AutomationTriggerType" ADD VALUE IF NOT EXISTS 'APPOINTMENT_NO_SHOW';
ALTER TYPE "EnrollmentExitReason" ADD VALUE IF NOT EXISTS 'APPOINTMENT_CHANGED';
ALTER TABLE "automation_enrollments" ADD COLUMN IF NOT EXISTS "context_json" JSONB;
