-- Unified Slice B: automation coverage/reliability + trigger honesty.
-- New trigger types map events that already emit; new step types are
-- executed by the existing automation runner (no second engine).
ALTER TYPE "AutomationTriggerType" ADD VALUE IF NOT EXISTS 'APPOINTMENT_BOOKED';
ALTER TYPE "AutomationTriggerType" ADD VALUE IF NOT EXISTS 'APPOINTMENT_CANCELLED';
ALTER TYPE "AutomationTriggerType" ADD VALUE IF NOT EXISTS 'DEAL_WON';
ALTER TYPE "AutomationTriggerType" ADD VALUE IF NOT EXISTS 'DEAL_LOST';
ALTER TYPE "AutomationTriggerType" ADD VALUE IF NOT EXISTS 'TASK_CREATED';
ALTER TYPE "AutomationTriggerType" ADD VALUE IF NOT EXISTS 'TASK_COMPLETED';
ALTER TYPE "AutomationTriggerType" ADD VALUE IF NOT EXISTS 'CONVERSATION_REPLY';
ALTER TYPE "AutomationStepType" ADD VALUE IF NOT EXISTS 'CREATE_TASK';
ALTER TYPE "AutomationStepType" ADD VALUE IF NOT EXISTS 'ASSIGN_OWNER';
ALTER TYPE "AutomationStepType" ADD VALUE IF NOT EXISTS 'INTERNAL_NOTIFICATION';
