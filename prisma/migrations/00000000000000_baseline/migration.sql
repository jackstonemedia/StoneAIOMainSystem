-- Phase 6 baseline squash (2026-12-17): generated with
-- `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script`.
-- Replaces the pre-baseline migration history archived in
-- prisma/migrations_archive_20261217/ (those migrations ALTERed core
-- tables no migration created, so a fresh DB could never be built).
-- EXISTING production DB: run ONCE before deploying this build:
--   npx prisma migrate resolve --applied 00000000000000_baseline
-- Fresh DB: `npx prisma migrate deploy` just works.
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "AdPlatform" AS ENUM ('GOOGLE', 'FACEBOOK');

-- CreateEnum
CREATE TYPE "AdAccountStatus" AS ENUM ('ACTIVE', 'NEEDS_ATTENTION', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "AdCampaignStatus" AS ENUM ('ACTIVE', 'PAUSED', 'DRAFT', 'ENDED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AdType" AS ENUM ('GOOGLE_SEARCH', 'GOOGLE_DISPLAY', 'FACEBOOK_FEED', 'FACEBOOK_LEAD');

-- CreateEnum
CREATE TYPE "BudgetType" AS ENUM ('DAILY', 'LIFETIME');

-- CreateEnum
CREATE TYPE "LeadSyncStatus" AS ENUM ('PENDING', 'SYNCED', 'FAILED');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('SUBSCRIBED', 'UNSUBSCRIBED', 'BOUNCED', 'COMPLAINED', 'PENDING_CONFIRMATION');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'SENDING', 'SENT', 'PAUSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AutomationStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AutomationTriggerType" AS ENUM ('CONTACT_CREATED', 'TAG_ADDED', 'TAG_REMOVED', 'FORM_SUBMITTED', 'LIST_JOINED', 'DEAL_STAGE_CHANGED', 'CUSTOM_FIELD_CHANGED', 'DATE_BASED', 'EMAIL_OPENED', 'EMAIL_LINK_CLICKED', 'MANUAL_ENROLLMENT', 'API_EVENT', 'APPOINTMENT_REMINDER', 'APPOINTMENT_NO_SHOW');

-- CreateEnum
CREATE TYPE "AutomationStepType" AS ENUM ('SEND_EMAIL', 'WAIT', 'CONDITION_BRANCH', 'ADD_TAG', 'REMOVE_TAG', 'UPDATE_FIELD', 'ADD_TO_LIST', 'REMOVE_FROM_LIST', 'WEBHOOK_CALL', 'GOAL_CHECK', 'EXIT_AUTOMATION');

-- CreateEnum
CREATE TYPE "EnrollmentExitReason" AS ENUM ('COMPLETED_ALL_STEPS', 'GOAL_MET', 'MANUALLY_REMOVED', 'UNSUBSCRIBED', 'SUPPRESSED', 'CONTACT_DELETED', 'REPLIED', 'EXITED_BY_STEP', 'APPOINTMENT_CHANGED');

-- CreateEnum
CREATE TYPE "EmailEventType" AS ENUM ('SENT', 'DELIVERED', 'DELIVERY_DELAYED', 'OPENED', 'CLICKED', 'BOUNCED', 'COMPLAINED', 'UNSUBSCRIBED', 'REPLIED');

-- CreateEnum
CREATE TYPE "ConsentSource" AS ENUM ('MANUAL_ADD', 'CSV_IMPORT', 'FORM_SUBMISSION', 'API', 'AUTOMATION');

-- CreateEnum
CREATE TYPE "SdrMode" AS ENUM ('COPILOT', 'AUTOPILOT');

-- CreateEnum
CREATE TYPE "SdrStatus" AS ENUM ('ACTIVE', 'PAUSED', 'DRAFT');

-- CreateEnum
CREATE TYPE "DossierStatus" AS ENUM ('DRAFTED', 'APPROVED', 'SENDING', 'ENGAGED', 'MEETING_BOOKED', 'BOUNCED', 'DECLINED');

-- CreateEnum
CREATE TYPE "SendingDomainStatus" AS ENUM ('PENDING', 'VERIFIED', 'FAILED');

-- CreateTable
CREATE TABLE "workspaces" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "plan" TEXT NOT NULL DEFAULT 'free',
    "stripe_customer_id" TEXT,
    "stripe_subscription_id" TEXT,
    "subscription_status" TEXT DEFAULT 'inactive',
    "trial_ends_at" TIMESTAMP(3),
    "credits_used" INTEGER NOT NULL DEFAULT 0,
    "credits_limit" INTEGER NOT NULL DEFAULT 500,
    "agent_mode" TEXT NOT NULL DEFAULT 'approve',
    "agent_name" TEXT NOT NULL DEFAULT 'AI Agent',
    "onboarding_completed_at" TIMESTAMP(3),
    "business_type" TEXT,
    "onboarding_progress_json" TEXT,
    "onboarding_skipped_at" TIMESTAMP(3),
    "require_two_factor" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "inbox_token" TEXT,
    "inbox_enabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_actions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "tool_name" TEXT NOT NULL,
    "args" JSONB NOT NULL,
    "label" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "result" JSONB,
    "chat_context" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_autonomy_grants" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "tool_name" TEXT NOT NULL,
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "granted_by" TEXT NOT NULL,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "agent_autonomy_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_conversations" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_conversation_messages" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_conversation_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_audit_logs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tool_name" TEXT NOT NULL,
    "args" JSONB NOT NULL,
    "result" JSONB,
    "mode" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_memories" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_memories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_token_usage" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "total_tokens" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_token_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_channels" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channel_type" TEXT NOT NULL,
    "avatar_url" TEXT,
    "welcome_message" TEXT,
    "away_message" TEXT,
    "widget_color" TEXT NOT NULL DEFAULT '#7dd3fc',
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "channel_connection_id" TEXT,
    "embed_token" TEXT,
    "settings_json" TEXT NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_channels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_channel_agents" (
    "inbox_channel_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "availability_status" TEXT NOT NULL DEFAULT 'online',

    CONSTRAINT "inbox_channel_agents_pkey" PRIMARY KEY ("inbox_channel_id","user_id")
);

-- CreateTable
CREATE TABLE "inbox_labels" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL DEFAULT '#7dd3fc',
    "show_on_sidebar" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbox_labels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_teams" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_team_members" (
    "team_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbox_team_members_pkey" PRIMARY KEY ("team_id","user_id")
);

-- CreateTable
CREATE TABLE "canned_responses" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'text',
    "folder" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "canned_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_contacts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "crm_contact_id" TEXT,
    "name" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "avatar_url" TEXT,
    "external_id" TEXT,
    "additional_attributes" TEXT,
    "last_activity_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_conversations" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "inbox_channel_id" TEXT NOT NULL,
    "inbox_contact_id" TEXT,
    "crm_contact_id" TEXT,
    "display_id" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "priority" TEXT,
    "subject" TEXT,
    "assigned_user_id" TEXT,
    "team_id" TEXT,
    "snoozed_until" TIMESTAMP(3),
    "first_reply_at" TIMESTAMP(3),
    "resolved_at" TIMESTAMP(3),
    "waiting_since" TIMESTAMP(3),
    "unread_count" INTEGER NOT NULL DEFAULT 0,
    "last_activity_at" TIMESTAMP(3),
    "additional_attributes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_messages" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "sender_type" TEXT NOT NULL,
    "sender_id" TEXT,
    "content_type" TEXT NOT NULL DEFAULT 'text',
    "content" TEXT NOT NULL,
    "content_attributes" TEXT,
    "private" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'sent',
    "external_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_conversation_labels" (
    "conversation_id" TEXT NOT NULL,
    "label_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbox_conversation_labels_pkey" PRIMARY KEY ("conversation_id","label_id")
);

-- CreateTable
CREATE TABLE "inbox_conversation_participants" (
    "conversation_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbox_conversation_participants_pkey" PRIMARY KEY ("conversation_id","user_id")
);

-- CreateTable
CREATE TABLE "inbox_mentions" (
    "id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "mentioned_id" TEXT NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbox_mentions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_agent_signatures" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_agent_signatures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_display_id_sequences" (
    "workspace_id" TEXT NOT NULL,
    "last_id" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "inbox_display_id_sequences_pkey" PRIMARY KEY ("workspace_id")
);

-- CreateTable
CREATE TABLE "workspace_members" (
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_members_pkey" PRIMARY KEY ("workspace_id","user_id")
);

-- CreateTable
CREATE TABLE "workspace_invites" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "token" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "invited_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "clerk_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_two_factor" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "secret_encrypted" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_two_factor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "two_factor_sessions" (
    "session_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "verified_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "two_factor_sessions_pkey" PRIMARY KEY ("session_id")
);

-- CreateTable
CREATE TABLE "agents" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "config" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_runs" (
    "id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),
    "trigger_data" TEXT,

    CONSTRAINT "agent_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_run_steps" (
    "id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "node_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "output" TEXT,
    "error" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "duration" INTEGER,

    CONSTRAINT "agent_run_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_messages" (
    "id" TEXT NOT NULL,
    "agent_id" TEXT,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contacts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "company_id" TEXT,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "middle_name" TEXT,
    "suffix" TEXT,
    "avatar_url" TEXT,
    "email" TEXT,
    "emails_json" TEXT,
    "phone" TEXT,
    "phones_json" TEXT,
    "location" TEXT,
    "title" TEXT,
    "lead_score" INTEGER NOT NULL DEFAULT 0,
    "owner_id" TEXT,
    "dnd_enabled" BOOLEAN NOT NULL DEFAULT false,
    "preferred_channel" TEXT NOT NULL DEFAULT 'email',
    "about" TEXT,
    "tags_json" TEXT NOT NULL DEFAULT '[]',
    "source" TEXT,
    "status" TEXT,
    "color" TEXT NOT NULL DEFAULT '#7dd3fc',
    "assigned_user_id" TEXT,
    "custom_fields_json" TEXT,
    "last_contacted_at" TIMESTAMP(3),
    "date_of_birth" TIMESTAMP(3),
    "preferred_name" TEXT,
    "social_profiles_json" TEXT,
    "addresses_json" TEXT,
    "contact_type" TEXT,
    "reporting_manager_id" TEXT,
    "team_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "ad_lead_id" TEXT,
    "last_email_opened_at" TIMESTAMP(3),
    "last_email_clicked_at" TIMESTAMP(3),
    "last_email_replied_at" TIMESTAMP(3),
    "total_emails_received" INTEGER NOT NULL DEFAULT 0,
    "total_opens" INTEGER NOT NULL DEFAULT 0,
    "total_replies" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "companies" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "logo_url" TEXT,
    "website" TEXT,
    "industry" TEXT,
    "location" TEXT,
    "employees" TEXT,
    "revenue" TEXT,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "custom_fields_json" TEXT,
    "tags_json" TEXT DEFAULT '[]',

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deals" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "company_id" TEXT,
    "contact_id" TEXT,
    "pipeline_stage_id" TEXT,
    "title" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "probability" INTEGER NOT NULL DEFAULT 0,
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "close_date" TIMESTAMP(3),
    "owner_id" TEXT,
    "description" TEXT,
    "won_lost_reason" TEXT,
    "days_in_stage" INTEGER NOT NULL DEFAULT 0,
    "last_activity" TIMESTAMP(3),
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "deal_type" TEXT,
    "competitor" TEXT,
    "probability_override" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "custom_fields_json" TEXT,
    "tags_json" TEXT DEFAULT '[]',
    "source" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "won_lost_notes" TEXT,

    CONSTRAINT "deals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "contact_id" TEXT,
    "company_id" TEXT,
    "deal_id" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "type" TEXT NOT NULL DEFAULT 'follow_up',
    "due_date" TIMESTAMP(3),
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "assignee_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activities" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT,
    "deal_id" TEXT,
    "contact_id" TEXT,
    "company_id" TEXT,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "duration" INTEGER,
    "outcome" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integrations" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "access_token" TEXT NOT NULL,
    "refresh_token" TEXT,
    "scopes" TEXT,
    "expires_at" TIMESTAMP(3),
    "account_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_connections" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "label" TEXT,
    "email" TEXT,
    "credentials_json" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "twilio_phone_number" TEXT,
    "outlook_subscription_id" TEXT,
    "outlook_subscription_expiry" TIMESTAMP(3),
    "gmail_history_id" TEXT,
    "last_polled_at" TIMESTAMP(3),
    "daily_send_limit" INTEGER NOT NULL DEFAULT 40,
    "sent_today_count" INTEGER NOT NULL DEFAULT 0,
    "last_sent_at" TIMESTAMP(3),
    "last_reset_at" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "consecutive_bounces" INTEGER NOT NULL DEFAULT 0,
    "min_delay_seconds" INTEGER NOT NULL DEFAULT 90,
    "max_delay_seconds" INTEGER NOT NULL DEFAULT 180,
    "warmup_day" INTEGER NOT NULL DEFAULT 0,
    "signature" TEXT,
    "auto_reply" BOOLEAN NOT NULL DEFAULT false,
    "auto_reply_text" TEXT,
    "archive_on_reply" BOOLEAN NOT NULL DEFAULT false,
    "quiet_hours_enabled" BOOLEAN NOT NULL DEFAULT false,
    "allow_cold_inbound" BOOLEAN NOT NULL DEFAULT false,
    "filtered_cold_count" INTEGER NOT NULL DEFAULT 0,
    "last_filtered_cold_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "channel_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "type" TEXT NOT NULL DEFAULT 'meeting',
    "location" TEXT,
    "contact_id" TEXT,
    "capture_source_id" TEXT,
    "capture_event_id" TEXT,
    "start_time" TIMESTAMP(3) NOT NULL,
    "end_time" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "contact_id" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'sms',
    "status" TEXT NOT NULL DEFAULT 'open',
    "unread_count" INTEGER NOT NULL DEFAULT 0,
    "subject" TEXT,
    "external_id" TEXT,
    "channel_connection_id" TEXT,
    "last_message_at" TIMESTAMP(3),
    "assigned_user_id" TEXT,
    "starred" BOOLEAN NOT NULL DEFAULT false,
    "snoozed_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation_messages" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'outbound',
    "external_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'sent',
    "channel" TEXT,
    "error_msg" TEXT,
    "attachments" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contact_events" (
    "id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT,
    "metadata_json" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contact_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_events" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT,
    "metadata_json" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_documents" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'Untitled Document',
    "content" TEXT DEFAULT '',
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_settings" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "crm_name" TEXT,
    "default_currency" TEXT,
    "fiscal_year_start" TEXT,
    "deal_stage_labels" TEXT,
    "admin_email" TEXT,
    "default_role" TEXT,
    "notify_new_lead" BOOLEAN NOT NULL DEFAULT false,
    "notify_deal_won" BOOLEAN NOT NULL DEFAULT false,
    "notify_deal_lost" BOOLEAN NOT NULL DEFAULT false,
    "weekly_digest" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bulk_actions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "target_count" INTEGER NOT NULL,
    "success_count" INTEGER NOT NULL,
    "failed_count" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'completed',
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "bulk_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pipelines" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "stale_threshold_days" INTEGER NOT NULL DEFAULT 14,
    "allow_stage_skip" BOOLEAN NOT NULL DEFAULT true,
    "enable_line_items" BOOLEAN NOT NULL DEFAULT false,
    "visible_tabs_json" TEXT DEFAULT '["overview","activity","line_items","files","automations"]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pipelines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pipeline_stages" (
    "id" TEXT NOT NULL,
    "pipeline_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#52677D',
    "order" INTEGER NOT NULL DEFAULT 0,
    "probability" INTEGER NOT NULL DEFAULT 0,
    "is_won" BOOLEAN NOT NULL DEFAULT false,
    "is_lost" BOOLEAN NOT NULL DEFAULT false,
    "required_fields_json" TEXT DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pipeline_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "smart_lists" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT DEFAULT '',
    "filters_json" TEXT NOT NULL DEFAULT '[]',
    "match_mode" TEXT NOT NULL DEFAULT 'all',
    "view_mode" TEXT NOT NULL DEFAULT 'table',
    "columns_json" TEXT NOT NULL DEFAULT '[]',
    "author" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "smart_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "smart_list_items" (
    "id" TEXT NOT NULL,
    "smart_list_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "smart_list_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "type" TEXT NOT NULL DEFAULT 'info',
    "read" BOOLEAN NOT NULL DEFAULT false,
    "link" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_fields" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "options_json" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "pipeline_id" TEXT,
    "scope" TEXT NOT NULL DEFAULT 'all',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tags" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#52677D',
    "is_shared" BOOLEAN NOT NULL DEFAULT true,
    "entity_type" TEXT NOT NULL DEFAULT 'all',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "won_lost_reasons" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pipeline_id" TEXT,
    "reason" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'both',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "won_lost_reasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunity_line_items" (
    "id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "unit_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "opportunity_line_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunity_activity_logs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "user_id" TEXT,
    "user_name" TEXT,
    "metadata_json" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "opportunity_activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunity_saved_views" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "pipeline_id" TEXT,
    "name" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "view_type" TEXT NOT NULL DEFAULT 'board',
    "filters_json" TEXT NOT NULL DEFAULT '[]',
    "sort_json" TEXT,
    "columns_json" TEXT,
    "card_config_json" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "opportunity_saved_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_endpoints" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "agent_id" TEXT,
    "url" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "events" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_endpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contact_relations" (
    "id" TEXT NOT NULL,
    "source_contact_id" TEXT NOT NULL,
    "target_contact_id" TEXT NOT NULL,
    "relationship_type" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contact_relations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachments" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_url" TEXT NOT NULL,
    "file_size" INTEGER,
    "file_type" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflows" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "trigger_type" TEXT,
    "folder_name" TEXT,
    "tags" TEXT NOT NULL DEFAULT '[]',
    "is_favorite" BOOLEAN NOT NULL DEFAULT false,
    "folder_id" TEXT,
    "last_run_at" TIMESTAMP(3),
    "last_run_status" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "engine_type" TEXT NOT NULL DEFAULT 'native',
    "definition_json" TEXT NOT NULL DEFAULT '{}',
    "variables_json" TEXT NOT NULL DEFAULT '{}',
    "settings_json" TEXT NOT NULL DEFAULT '{}',
    "error_workflow_id" TEXT,
    "execution_count" INTEGER NOT NULL DEFAULT 0,
    "success_count" INTEGER NOT NULL DEFAULT 0,
    "failure_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "workflows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_runs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "workflow_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "duration_ms" INTEGER,
    "step_count" INTEGER NOT NULL DEFAULT 0,
    "trigger_data" TEXT,
    "error_message" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "engine_type" TEXT NOT NULL DEFAULT 'native',
    "run_data" TEXT NOT NULL DEFAULT '{}',
    "waiting_node_id" TEXT,
    "resume_at" TIMESTAMP(3),

    CONSTRAINT "workflow_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_folders" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automation_folders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_tables" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automation_tables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_table_fields" (
    "id" TEXT NOT NULL,
    "table_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'TEXT',
    "options" TEXT NOT NULL DEFAULT '[]',
    "order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_table_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_table_records" (
    "id" TEXT NOT NULL,
    "table_id" TEXT NOT NULL,
    "cells" TEXT NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automation_table_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_releases" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_releases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "native_workflow_definitions" (
    "id" TEXT NOT NULL,
    "workflow_id" TEXT NOT NULL,
    "nodes_json" TEXT NOT NULL DEFAULT '[]',
    "edges_json" TEXT NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "native_workflow_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_credentials" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "data_encrypted" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workflow_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_schedules" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "workflow_id" TEXT NOT NULL,
    "node_id" TEXT NOT NULL,
    "cron_expr" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "last_run_at" TIMESTAMP(3),
    "next_run_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_webhooks" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "workflow_id" TEXT NOT NULL,
    "node_id" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'POST',
    "secret" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_webhooks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_templates" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL,
    "tags" TEXT NOT NULL DEFAULT '[]',
    "definition_json" TEXT NOT NULL,
    "thumbnail_url" TEXT,
    "usage_count" INTEGER NOT NULL DEFAULT 0,
    "is_system" BOOLEAN NOT NULL DEFAULT true,
    "workspace_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_trigger_subscriptions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "workflow_id" TEXT NOT NULL,
    "node_id" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "filters_json" TEXT NOT NULL DEFAULT '{}',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_trigger_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_accounts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "platform" "AdPlatform" NOT NULL,
    "external_account_id" TEXT NOT NULL,
    "account_name" TEXT NOT NULL,
    "access_token" TEXT NOT NULL,
    "refresh_token" TEXT NOT NULL DEFAULT '',
    "token_expires_at" TIMESTAMP(3),
    "token_last_refreshed_at" TIMESTAMP(3),
    "facebook_pages" TEXT NOT NULL DEFAULT '[]',
    "status" "AdAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "connected_by_user_id" TEXT NOT NULL,
    "last_sync_at" TIMESTAMP(3),
    "last_poll_at" TIMESTAMP(3),
    "disconnected_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_campaigns" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "ad_account_id" TEXT NOT NULL,
    "platform" "AdPlatform" NOT NULL,
    "ad_type" "AdType" NOT NULL,
    "platform_campaign_id" TEXT,
    "platform_ad_set_id" TEXT,
    "platform_ad_group_id" TEXT,
    "platform_ad_id" TEXT,
    "name" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "status" "AdCampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "rejection_reason" TEXT,
    "budget_type" "BudgetType" NOT NULL,
    "budget_amount_cents" INTEGER NOT NULL,
    "schedule_type" TEXT NOT NULL,
    "start_date" TIMESTAMP(3),
    "end_date" TIMESTAMP(3),
    "bid_strategy" TEXT,
    "target_cpa_cents" INTEGER,
    "targeting_json" TEXT NOT NULL DEFAULT '{}',
    "creative_json" TEXT NOT NULL DEFAULT '{}',
    "cached_spend_30d_cents" INTEGER NOT NULL DEFAULT 0,
    "cached_leads_30d" INTEGER NOT NULL DEFAULT 0,
    "cached_ctr_30d" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "metrics_cached_at" TIMESTAMP(3),
    "created_by_user_id" TEXT NOT NULL,
    "last_edited_by_user_id" TEXT NOT NULL,
    "launched_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_metric_snapshots" (
    "id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "spend_cents" INTEGER NOT NULL DEFAULT 0,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "leads" INTEGER NOT NULL DEFAULT 0,
    "ctr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cost_per_lead_cents" INTEGER,
    "synced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_metric_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_leads" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "platform" "AdPlatform" NOT NULL,
    "platform_lead_id" TEXT NOT NULL,
    "facebook_form_id" TEXT,
    "lead_name" TEXT,
    "lead_email" TEXT,
    "lead_phone" TEXT,
    "raw_data_json" TEXT NOT NULL DEFAULT '{}',
    "sync_status" "LeadSyncStatus" NOT NULL DEFAULT 'PENDING',
    "sync_error" TEXT,
    "sync_attempts" INTEGER NOT NULL DEFAULT 0,
    "synced_at" TIMESTAMP(3),
    "captured_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_workspace_settings" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "default_daily_budget_cents" INTEGER,
    "lead_notifications_enabled" BOOLEAN NOT NULL DEFAULT true,
    "lead_notification_mode" TEXT NOT NULL DEFAULT 'IN_APP',
    "ai_assisted_creative_default" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_workspace_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ads_oauth_states" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ads_oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_generation_jobs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "niche" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "max_leads" INTEGER NOT NULL DEFAULT 100,
    "leads_found" INTEGER NOT NULL DEFAULT 0,
    "leads_returned" INTEGER NOT NULL DEFAULT 0,
    "search_query" TEXT,
    "expanded_query" TEXT,
    "progress_pct" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT,
    "error_message" TEXT,
    "queued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "lead_generation_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leads" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "source_url" TEXT NOT NULL,
    "discovery_engine" TEXT,
    "business_name" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "website" TEXT,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "country" TEXT DEFAULT 'US',
    "postal_code" TEXT,
    "category" TEXT,
    "confidence_score" INTEGER,
    "phone_source" TEXT,
    "phone_validated" BOOLEAN NOT NULL DEFAULT false,
    "is_duplicate" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_lead_history" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "phone" TEXT,
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "times_returned" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "user_lead_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_lead_quotas" (
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "date" DATE NOT NULL DEFAULT CURRENT_DATE,
    "leads_used" INTEGER NOT NULL DEFAULT 0,
    "leads_requested" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "daily_lead_quotas_pkey" PRIMARY KEY ("workspace_id","user_id","date")
);

-- CreateTable
CREATE TABLE "help_center_portals" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "domain" TEXT,
    "color" TEXT NOT NULL DEFAULT '#4f46e5',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "help_center_portals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "help_center_categories" (
    "id" TEXT NOT NULL,
    "portal_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "help_center_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "help_center_articles" (
    "id" TEXT NOT NULL,
    "portal_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "author_id" TEXT NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "help_center_articles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contact_segments" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "query_filter" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contact_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_campaigns" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "inbox_channel_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "segment_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "scheduled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_lists" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "double_opt_in" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contact_list_memberships" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "list_id" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'SUBSCRIBED',
    "consent_source" "ConsentSource" NOT NULL,
    "consent_timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contact_list_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_segments" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "filter_definition" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_templates" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "block_json" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_campaigns" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "draft_id" TEXT,
    "cold_contacts" BOOLEAN NOT NULL DEFAULT false,
    "audience_summary" TEXT,
    "recipient_count" INTEGER,
    "send_window" JSONB,
    "idempotency_key" TEXT,
    "block_json" JSONB NOT NULL,
    "list_id" TEXT,
    "segment_id" TEXT,
    "smart_list_id" TEXT,
    "scheduled_at_utc" TIMESTAMP(3),
    "sent_at_utc" TIMESTAMP(3),
    "ab_test_config" JSONB,
    "multi_day_progress" JSONB,
    "daily_batch_limit" INTEGER,
    "sending_window_start" TEXT DEFAULT '09:00',
    "sending_window_end" TEXT DEFAULT '17:00',
    "sending_timezone" TEXT DEFAULT 'America/New_York',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_recipients" (
    "id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "channel_connection_id" TEXT,
    "variant" TEXT,
    "scheduled_for_date" TIMESTAMP(3),
    "sent_at" TIMESTAMP(3),
    "opened_at" TIMESTAMP(3),
    "clicked_at" TIMESTAMP(3),
    "replied_at" TIMESTAMP(3),
    "unsubscribed_at" TIMESTAMP(3),
    "status" TEXT NOT NULL,
    "resend_message_id" TEXT,

    CONSTRAINT "campaign_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_automations" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "AutomationStatus" NOT NULL DEFAULT 'DRAFT',
    "trigger_type" "AutomationTriggerType" NOT NULL,
    "trigger_config" JSONB NOT NULL,
    "canvas_json" JSONB NOT NULL,
    "reentry_allowed" BOOLEAN NOT NULL DEFAULT false,
    "reentry_cooldown_days" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_automations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_enrollments" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "automation_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "current_step_id" TEXT,
    "resume_at" TIMESTAMP(3),
    "last_error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "enrolled_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "exited_at" TIMESTAMP(3),
    "exit_reason" "EnrollmentExitReason",
    "context_json" JSONB,

    CONSTRAINT "automation_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_events" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "campaign_id" TEXT,
    "automation_enrollment_id" TEXT,
    "event_type" "EmailEventType" NOT NULL,
    "link_url" TEXT,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_bot_suspected" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB,

    CONSTRAINT "email_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_suppression_entries" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_suppression_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "autonomous_sdr_agents" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "target_icp" JSONB NOT NULL,
    "value_proposition" TEXT NOT NULL,
    "primary_offer" TEXT NOT NULL,
    "calendar_url" TEXT,
    "mode" "SdrMode" NOT NULL DEFAULT 'COPILOT',
    "status" "SdrStatus" NOT NULL DEFAULT 'ACTIVE',
    "daily_limit" INTEGER NOT NULL DEFAULT 35,
    "sequence_config" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "autonomous_sdr_agents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sdr_lead_dossiers" (
    "id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "contact_id" TEXT,
    "business_name" TEXT NOT NULL,
    "website_url" TEXT,
    "contact_email" TEXT,
    "contact_phone" TEXT,
    "contact_name" TEXT,
    "website_summary" TEXT NOT NULL,
    "hook_angle" TEXT NOT NULL,
    "drafted_subject" TEXT NOT NULL,
    "drafted_body" TEXT NOT NULL,
    "sequence_steps" JSONB NOT NULL,
    "status" "DossierStatus" NOT NULL DEFAULT 'DRAFTED',
    "metrics" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sdr_lead_dossiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processed_webhook_events" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'processed',
    "meta_json" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sending_domains" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "resend_domain_id" TEXT NOT NULL,
    "status" "SendingDomainStatus" NOT NULL DEFAULT 'PENDING',
    "region" TEXT,
    "dns_records" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verified_at" TIMESTAMP(3),

    CONSTRAINT "sending_domains_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_profiles" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "business_name" TEXT NOT NULL,
    "business_type" TEXT NOT NULL,
    "services" TEXT NOT NULL,
    "service_area" TEXT NOT NULL,
    "sender_name" TEXT NOT NULL,
    "reply_to_email" TEXT NOT NULL,
    "physical_address" TEXT NOT NULL,
    "booking_link" TEXT,
    "phone" TEXT,
    "customer_type" TEXT,
    "voice_description" TEXT,
    "words_to_avoid" TEXT,
    "website_url" TEXT,
    "differentiators" TEXT,
    "guarantees_proof" TEXT,
    "timezone" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "writing_samples" (
    "id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "style_summary" JSONB,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "writing_samples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_drafts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "current_phase" TEXT NOT NULL DEFAULT 'goal',
    "status" TEXT NOT NULL DEFAULT 'interviewing',
    "profile_snapshot" JSONB NOT NULL,
    "conversation" JSONB NOT NULL DEFAULT '[]',
    "checklists" JSONB NOT NULL DEFAULT '{}',
    "brief" JSONB,
    "brief_version" INTEGER NOT NULL DEFAULT 0,
    "plan" JSONB,
    "plan_version" INTEGER NOT NULL DEFAULT 0,
    "sequence" JSONB,
    "profile_noted_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "campaign_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reaction_rules" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "draft_id" TEXT NOT NULL,
    "priority" INTEGER NOT NULL,
    "source_order" INTEGER NOT NULL,
    "condition" TEXT NOT NULL,
    "condition_params" JSONB NOT NULL DEFAULT '{}',
    "action" TEXT NOT NULL,
    "action_params" JSONB NOT NULL DEFAULT '{}',
    "decision_window_hours" INTEGER NOT NULL DEFAULT 72,
    "delay_minutes" INTEGER NOT NULL DEFAULT 60,
    "readback" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reaction_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_emails" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "draft_id" TEXT NOT NULL,
    "campaign_id" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'scheduled',
    "order" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL DEFAULT 'Email 1',
    "purpose" TEXT,
    "timing_rule" JSONB,
    "receives_rule" JSONB,
    "subject_variants" JSONB NOT NULL,
    "subject_selected" INTEGER NOT NULL DEFAULT 0,
    "preview_text" TEXT,
    "body_html" TEXT NOT NULL,
    "body_text" TEXT NOT NULL,
    "cta" JSONB,
    "fact_map" JSONB NOT NULL DEFAULT '[]',
    "versions" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "scheduled_at_utc" TIMESTAMP(3),
    "cold_ack" BOOLEAN NOT NULL DEFAULT false,
    "recipient_count" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "campaign_emails_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipient_states" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "draft_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "current_email_id" TEXT,
    "next_email_order" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'active',
    "first_sent_at" TIMESTAMP(3),
    "last_sent_at" TIMESTAMP(3),
    "next_send_at" TIMESTAMP(3),
    "signals" JSONB NOT NULL DEFAULT '{}',
    "history" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "recipient_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_conversations" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'New Conversation',
    "project_id" TEXT,
    "pinned_at" TIMESTAMP(3),
    "mode" TEXT NOT NULL DEFAULT 'unset',
    "thinking" TEXT NOT NULL DEFAULT 'auto',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistant_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_messages" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "parts" JSONB NOT NULL,
    "thought_signatures" JSONB,
    "status" TEXT NOT NULL DEFAULT 'complete',
    "model" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "feedback" JSONB,
    "searchable_text" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistant_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_tool_calls" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "conversation_id" TEXT,
    "message_id" TEXT,
    "task_run_id" TEXT,
    "source" TEXT NOT NULL DEFAULT 'chat',
    "tool_name" TEXT NOT NULL,
    "risk" TEXT NOT NULL,
    "args" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "result" JSONB,
    "error" TEXT,
    "approved_by_user_id" TEXT,
    "decided_at" TIMESTAMP(3),
    "executed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistant_tool_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_settings" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "default_mode" TEXT NOT NULL DEFAULT 'ask',
    "thinking" TEXT NOT NULL DEFAULT 'auto',
    "voice" TEXT NOT NULL DEFAULT 'default',
    "speed" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "memory_enabled" BOOLEAN NOT NULL DEFAULT true,
    "past_chat_search" BOOLEAN NOT NULL DEFAULT true,
    "notify" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistant_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_workspace_settings" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "max_mode" TEXT NOT NULL DEFAULT 'full',
    "full_autonomy_roles" JSONB NOT NULL DEFAULT '["owner", "admin"]',
    "require_approval_for" JSONB NOT NULL DEFAULT '{}',
    "bulk_threshold" INTEGER NOT NULL DEFAULT 25,
    "daily_limits" JSONB NOT NULL DEFAULT '{}',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistant_workspace_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_usage" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "messages" INTEGER NOT NULL DEFAULT 0,
    "searches" INTEGER NOT NULL DEFAULT 0,
    "research_runs" INTEGER NOT NULL DEFAULT 0,
    "images" INTEGER NOT NULL DEFAULT 0,
    "tokens" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistant_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_memories" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'general',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistant_memories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_scheduled_tasks" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "cron" TEXT NOT NULL DEFAULT '0 9 * * *',
    "mode" TEXT NOT NULL DEFAULT 'read_only',
    "status" TEXT NOT NULL DEFAULT 'active',
    "last_run_at" TIMESTAMP(3),
    "next_run_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistant_scheduled_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_task_runs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "result_text" TEXT,
    "error" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "assistant_task_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_projects" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL DEFAULT '#3b82f6',
    "icon" TEXT NOT NULL DEFAULT 'folder',
    "instructions" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'private',
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistant_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_project_files" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL DEFAULT 0,
    "storage_url" TEXT,
    "extracted_text" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ready',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistant_project_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_project_links" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "label" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_project_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "landing_pages" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "seo_title" TEXT,
    "seo_desc" TEXT,
    "sections_json" JSONB NOT NULL,
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "landing_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "landing_page_views" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "page_id" TEXT NOT NULL,
    "referrer" TEXT,
    "viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "landing_page_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_responses" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "page_id" TEXT NOT NULL,
    "contact_id" TEXT,
    "answers_json" JSONB NOT NULL,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "funnel_id" TEXT,
    "funnel_step_id" TEXT,

    CONSTRAINT "form_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "funnels" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "funnels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "funnel_steps" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "funnel_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "landing_page_id" TEXT NOT NULL,
    "offer_title" TEXT,
    "offer_body" TEXT,
    "tag_on_submit" TEXT,
    "campaign_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "funnel_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "funnel_step_views" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "funnel_id" TEXT NOT NULL,
    "step_id" TEXT NOT NULL,
    "referrer" TEXT,
    "viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "funnel_step_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capture_sources" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "public_key" TEXT NOT NULL,
    "secret_hash" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "tag" TEXT,
    "create_task" BOOLEAN NOT NULL DEFAULT true,
    "task_due_hours" INTEGER NOT NULL DEFAULT 24,
    "allowed_origins_json" TEXT NOT NULL DEFAULT '[]',
    "slug" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'America/Los_Angeles',
    "booking_title" TEXT,
    "booking_description" TEXT,
    "hours_json" TEXT NOT NULL DEFAULT '{"days":[1,2,3,4,5],"startHour":9,"endHour":17}',
    "durations_json" TEXT NOT NULL DEFAULT '[15,30,45,60]',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "capture_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capture_events" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "capture_source_id" TEXT,
    "contact_id" TEXT,
    "task_id" TEXT,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'accepted',
    "dedupe_key" TEXT,
    "identity_key" TEXT,
    "utm_json" TEXT,
    "referrer" TEXT,
    "metadata_json" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "capture_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feedback_items" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "contact_id" TEXT,
    "company_id" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'feedback',
    "body" TEXT NOT NULL,
    "page_url" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "source" TEXT NOT NULL DEFAULT 'in_app',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feedback_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_links" (
    "id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "label" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "feature_plan" TEXT NOT NULL DEFAULT 'complete',
    "duration_days" INTEGER NOT NULL DEFAULT 30,
    "ai_token_cap" INTEGER NOT NULL DEFAULT 2500000,
    "max_redemptions" INTEGER NOT NULL DEFAULT 1,
    "redemption_count" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3),
    "allowed_email" TEXT,
    "allowed_domain" TEXT,
    "allow_owner_multiple" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "access_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_access_grants" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "access_link_id" TEXT,
    "owner_id" TEXT NOT NULL,
    "feature_plan" TEXT NOT NULL DEFAULT 'complete',
    "ai_token_cap" INTEGER NOT NULL DEFAULT 2500000,
    "status" TEXT NOT NULL DEFAULT 'active',
    "starts_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "extended_days" INTEGER NOT NULL DEFAULT 0,
    "converted_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_audit_events" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT,
    "access_link_id" TEXT,
    "grant_id" TEXT,
    "actor_id" TEXT,
    "event_type" TEXT NOT NULL,
    "reason" TEXT,
    "metadata_json" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workspaces_inbox_token_key" ON "workspaces"("inbox_token");

-- CreateIndex
CREATE UNIQUE INDEX "agent_token_usage_workspace_id_month_key" ON "agent_token_usage"("workspace_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_channels_embed_token_key" ON "inbox_channels"("embed_token");

-- CreateIndex
CREATE INDEX "inbox_channels_workspace_id_idx" ON "inbox_channels"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_labels_workspace_id_title_key" ON "inbox_labels"("workspace_id", "title");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_teams_workspace_id_name_key" ON "inbox_teams"("workspace_id", "name");

-- CreateIndex
CREATE INDEX "canned_responses_workspace_id_idx" ON "canned_responses"("workspace_id");

-- CreateIndex
CREATE INDEX "inbox_contacts_workspace_id_idx" ON "inbox_contacts"("workspace_id");

-- CreateIndex
CREATE INDEX "inbox_contacts_external_id_idx" ON "inbox_contacts"("external_id");

-- CreateIndex
CREATE INDEX "inbox_conversations_workspace_id_idx" ON "inbox_conversations"("workspace_id");

-- CreateIndex
CREATE INDEX "inbox_conversations_inbox_channel_id_idx" ON "inbox_conversations"("inbox_channel_id");

-- CreateIndex
CREATE INDEX "inbox_conversations_status_idx" ON "inbox_conversations"("status");

-- CreateIndex
CREATE INDEX "inbox_conversations_assigned_user_id_idx" ON "inbox_conversations"("assigned_user_id");

-- CreateIndex
CREATE INDEX "inbox_conversations_workspace_id_crm_contact_id_idx" ON "inbox_conversations"("workspace_id", "crm_contact_id");

-- CreateIndex
CREATE INDEX "inbox_messages_conversation_id_idx" ON "inbox_messages"("conversation_id");

-- CreateIndex
CREATE INDEX "inbox_messages_workspace_id_idx" ON "inbox_messages"("workspace_id");

-- CreateIndex
CREATE INDEX "inbox_mentions_mentioned_id_idx" ON "inbox_mentions"("mentioned_id");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_agent_signatures_workspace_id_user_id_key" ON "inbox_agent_signatures"("workspace_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_invites_token_key" ON "workspace_invites"("token");

-- CreateIndex
CREATE INDEX "workspace_invites_workspace_id_idx" ON "workspace_invites"("workspace_id");

-- CreateIndex
CREATE INDEX "workspace_invites_token_idx" ON "workspace_invites"("token");

-- CreateIndex
CREATE UNIQUE INDEX "users_clerk_id_key" ON "users"("clerk_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_two_factor_user_id_key" ON "user_two_factor"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "contacts_ad_lead_id_key" ON "contacts"("ad_lead_id");

-- CreateIndex
CREATE INDEX "contacts_workspace_id_idx" ON "contacts"("workspace_id");

-- CreateIndex
CREATE INDEX "contacts_email_idx" ON "contacts"("email");

-- CreateIndex
CREATE INDEX "deals_workspace_id_idx" ON "deals"("workspace_id");

-- CreateIndex
CREATE INDEX "deals_pipeline_stage_id_idx" ON "deals"("pipeline_stage_id");

-- CreateIndex
CREATE INDEX "deals_workspace_id_contact_id_idx" ON "deals"("workspace_id", "contact_id");

-- CreateIndex
CREATE INDEX "deals_workspace_id_company_id_idx" ON "deals"("workspace_id", "company_id");

-- CreateIndex
CREATE INDEX "tasks_workspace_id_contact_id_idx" ON "tasks"("workspace_id", "contact_id");

-- CreateIndex
CREATE INDEX "tasks_workspace_id_company_id_idx" ON "tasks"("workspace_id", "company_id");

-- CreateIndex
CREATE INDEX "tasks_workspace_id_deal_id_idx" ON "tasks"("workspace_id", "deal_id");

-- CreateIndex
CREATE INDEX "activities_workspace_id_contact_id_idx" ON "activities"("workspace_id", "contact_id");

-- CreateIndex
CREATE INDEX "activities_workspace_id_company_id_idx" ON "activities"("workspace_id", "company_id");

-- CreateIndex
CREATE INDEX "activities_workspace_id_deal_id_idx" ON "activities"("workspace_id", "deal_id");

-- CreateIndex
CREATE UNIQUE INDEX "integrations_workspace_id_provider_key" ON "integrations"("workspace_id", "provider");

-- CreateIndex
CREATE INDEX "channel_connections_workspace_id_idx" ON "channel_connections"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "channel_connections_workspace_id_provider_email_key" ON "channel_connections"("workspace_id", "provider", "email");

-- CreateIndex
CREATE UNIQUE INDEX "appointments_capture_event_id_key" ON "appointments"("capture_event_id");

-- CreateIndex
CREATE INDEX "appointments_workspace_id_start_time_idx" ON "appointments"("workspace_id", "start_time");

-- CreateIndex
CREATE INDEX "appointments_contact_id_start_time_idx" ON "appointments"("contact_id", "start_time");

-- CreateIndex
CREATE INDEX "conversations_contact_id_idx" ON "conversations"("contact_id");

-- CreateIndex
CREATE INDEX "conversations_workspace_id_contact_id_idx" ON "conversations"("workspace_id", "contact_id");

-- CreateIndex
CREATE INDEX "contact_events_contact_id_created_at_idx" ON "contact_events"("contact_id", "created_at");

-- CreateIndex
CREATE INDEX "company_events_company_id_created_at_idx" ON "company_events"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "crm_documents_workspace_id_idx" ON "crm_documents"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_settings_workspace_id_key" ON "crm_settings"("workspace_id");

-- CreateIndex
CREATE INDEX "bulk_actions_workspace_id_idx" ON "bulk_actions"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "smart_list_items_smart_list_id_contact_id_key" ON "smart_list_items"("smart_list_id", "contact_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_workspace_id_key_key" ON "notification_preferences"("workspace_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "tags_workspace_id_name_key" ON "tags"("workspace_id", "name");

-- CreateIndex
CREATE INDEX "opportunity_line_items_deal_id_idx" ON "opportunity_line_items"("deal_id");

-- CreateIndex
CREATE INDEX "opportunity_activity_logs_workspace_id_idx" ON "opportunity_activity_logs"("workspace_id");

-- CreateIndex
CREATE INDEX "opportunity_activity_logs_deal_id_idx" ON "opportunity_activity_logs"("deal_id");

-- CreateIndex
CREATE INDEX "opportunity_saved_views_workspace_id_idx" ON "opportunity_saved_views"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "contact_relations_source_contact_id_target_contact_id_relat_key" ON "contact_relations"("source_contact_id", "target_contact_id", "relationship_type");

-- CreateIndex
CREATE INDEX "attachments_entity_type_entity_id_idx" ON "attachments"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "workflows_workspace_id_idx" ON "workflows"("workspace_id");

-- CreateIndex
CREATE INDEX "workflow_runs_workflow_id_idx" ON "workflow_runs"("workflow_id");

-- CreateIndex
CREATE INDEX "workflow_runs_workspace_id_idx" ON "workflow_runs"("workspace_id");

-- CreateIndex
CREATE INDEX "automation_folders_workspace_id_idx" ON "automation_folders"("workspace_id");

-- CreateIndex
CREATE INDEX "automation_tables_workspace_id_idx" ON "automation_tables"("workspace_id");

-- CreateIndex
CREATE INDEX "automation_table_fields_table_id_idx" ON "automation_table_fields"("table_id");

-- CreateIndex
CREATE INDEX "automation_table_records_table_id_idx" ON "automation_table_records"("table_id");

-- CreateIndex
CREATE INDEX "automation_releases_workspace_id_idx" ON "automation_releases"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "native_workflow_definitions_workflow_id_key" ON "native_workflow_definitions"("workflow_id");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_credentials_workspace_id_name_type_key" ON "workflow_credentials"("workspace_id", "name", "type");

-- CreateIndex
CREATE INDEX "workflow_schedules_workspace_id_active_idx" ON "workflow_schedules"("workspace_id", "active");

-- CreateIndex
CREATE INDEX "workflow_schedules_next_run_at_active_idx" ON "workflow_schedules"("next_run_at", "active");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_webhooks_path_key" ON "workflow_webhooks"("path");

-- CreateIndex
CREATE INDEX "workflow_webhooks_path_idx" ON "workflow_webhooks"("path");

-- CreateIndex
CREATE INDEX "workflow_webhooks_workspace_id_idx" ON "workflow_webhooks"("workspace_id");

-- CreateIndex
CREATE INDEX "workflow_templates_category_idx" ON "workflow_templates"("category");

-- CreateIndex
CREATE INDEX "crm_trigger_subscriptions_workspace_id_entity_type_event_ty_idx" ON "crm_trigger_subscriptions"("workspace_id", "entity_type", "event_type", "active");

-- CreateIndex
CREATE INDEX "ad_accounts_workspace_id_idx" ON "ad_accounts"("workspace_id");

-- CreateIndex
CREATE INDEX "ad_accounts_status_idx" ON "ad_accounts"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ad_accounts_workspace_id_platform_key" ON "ad_accounts"("workspace_id", "platform");

-- CreateIndex
CREATE INDEX "ad_campaigns_workspace_id_idx" ON "ad_campaigns"("workspace_id");

-- CreateIndex
CREATE INDEX "ad_campaigns_ad_account_id_idx" ON "ad_campaigns"("ad_account_id");

-- CreateIndex
CREATE INDEX "ad_campaigns_status_idx" ON "ad_campaigns"("status");

-- CreateIndex
CREATE INDEX "ad_campaigns_platform_idx" ON "ad_campaigns"("platform");

-- CreateIndex
CREATE INDEX "ad_campaigns_workspace_id_status_idx" ON "ad_campaigns"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "ad_metric_snapshots_campaign_id_idx" ON "ad_metric_snapshots"("campaign_id");

-- CreateIndex
CREATE INDEX "ad_metric_snapshots_date_idx" ON "ad_metric_snapshots"("date");

-- CreateIndex
CREATE UNIQUE INDEX "ad_metric_snapshots_campaign_id_date_key" ON "ad_metric_snapshots"("campaign_id", "date");

-- CreateIndex
CREATE INDEX "ad_leads_workspace_id_idx" ON "ad_leads"("workspace_id");

-- CreateIndex
CREATE INDEX "ad_leads_campaign_id_idx" ON "ad_leads"("campaign_id");

-- CreateIndex
CREATE INDEX "ad_leads_sync_status_idx" ON "ad_leads"("sync_status");

-- CreateIndex
CREATE INDEX "ad_leads_captured_at_idx" ON "ad_leads"("captured_at");

-- CreateIndex
CREATE UNIQUE INDEX "ad_leads_platform_platform_lead_id_key" ON "ad_leads"("platform", "platform_lead_id");

-- CreateIndex
CREATE UNIQUE INDEX "ad_workspace_settings_workspace_id_key" ON "ad_workspace_settings"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "ads_oauth_states_state_key" ON "ads_oauth_states"("state");

-- CreateIndex
CREATE INDEX "ads_oauth_states_state_idx" ON "ads_oauth_states"("state");

-- CreateIndex
CREATE INDEX "ads_oauth_states_expires_at_idx" ON "ads_oauth_states"("expires_at");

-- CreateIndex
CREATE INDEX "lead_generation_jobs_workspace_id_idx" ON "lead_generation_jobs"("workspace_id");

-- CreateIndex
CREATE INDEX "lead_generation_jobs_user_id_idx" ON "lead_generation_jobs"("user_id");

-- CreateIndex
CREATE INDEX "lead_generation_jobs_status_idx" ON "lead_generation_jobs"("status");

-- CreateIndex
CREATE INDEX "leads_job_id_idx" ON "leads"("job_id");

-- CreateIndex
CREATE INDEX "leads_workspace_id_idx" ON "leads"("workspace_id");

-- CreateIndex
CREATE INDEX "leads_user_id_idx" ON "leads"("user_id");

-- CreateIndex
CREATE INDEX "leads_confidence_score_idx" ON "leads"("confidence_score");

-- CreateIndex
CREATE INDEX "user_lead_history_workspace_id_user_id_normalized_name_city_idx" ON "user_lead_history"("workspace_id", "user_id", "normalized_name", "city", "state");

-- CreateIndex
CREATE UNIQUE INDEX "user_lead_history_workspace_id_user_id_normalized_name_city_key" ON "user_lead_history"("workspace_id", "user_id", "normalized_name", "city", "state");

-- CreateIndex
CREATE UNIQUE INDEX "help_center_portals_workspace_id_key" ON "help_center_portals"("workspace_id");

-- CreateIndex
CREATE INDEX "help_center_categories_portal_id_idx" ON "help_center_categories"("portal_id");

-- CreateIndex
CREATE INDEX "help_center_articles_portal_id_idx" ON "help_center_articles"("portal_id");

-- CreateIndex
CREATE INDEX "help_center_articles_category_id_idx" ON "help_center_articles"("category_id");

-- CreateIndex
CREATE INDEX "contact_segments_workspace_id_idx" ON "contact_segments"("workspace_id");

-- CreateIndex
CREATE INDEX "inbox_campaigns_workspace_id_idx" ON "inbox_campaigns"("workspace_id");

-- CreateIndex
CREATE INDEX "inbox_campaigns_inbox_channel_id_idx" ON "inbox_campaigns"("inbox_channel_id");

-- CreateIndex
CREATE INDEX "email_lists_workspace_id_idx" ON "email_lists"("workspace_id");

-- CreateIndex
CREATE INDEX "contact_list_memberships_workspace_id_idx" ON "contact_list_memberships"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "contact_list_memberships_contact_id_list_id_key" ON "contact_list_memberships"("contact_id", "list_id");

-- CreateIndex
CREATE INDEX "email_segments_workspace_id_idx" ON "email_segments"("workspace_id");

-- CreateIndex
CREATE INDEX "email_templates_workspace_id_idx" ON "email_templates"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "email_campaigns_idempotency_key_key" ON "email_campaigns"("idempotency_key");

-- CreateIndex
CREATE INDEX "email_campaigns_workspace_id_idx" ON "email_campaigns"("workspace_id");

-- CreateIndex
CREATE INDEX "campaign_recipients_campaign_id_idx" ON "campaign_recipients"("campaign_id");

-- CreateIndex
CREATE INDEX "campaign_recipients_contact_id_idx" ON "campaign_recipients"("contact_id");

-- CreateIndex
CREATE INDEX "campaign_recipients_channel_connection_id_idx" ON "campaign_recipients"("channel_connection_id");

-- CreateIndex
CREATE INDEX "campaign_recipients_resend_message_id_idx" ON "campaign_recipients"("resend_message_id");

-- CreateIndex
CREATE INDEX "email_automations_workspace_id_idx" ON "email_automations"("workspace_id");

-- CreateIndex
CREATE INDEX "automation_enrollments_workspace_id_idx" ON "automation_enrollments"("workspace_id");

-- CreateIndex
CREATE INDEX "automation_enrollments_automation_id_idx" ON "automation_enrollments"("automation_id");

-- CreateIndex
CREATE INDEX "automation_enrollments_contact_id_idx" ON "automation_enrollments"("contact_id");

-- CreateIndex
CREATE INDEX "email_events_workspace_id_idx" ON "email_events"("workspace_id");

-- CreateIndex
CREATE INDEX "email_events_contact_id_idx" ON "email_events"("contact_id");

-- CreateIndex
CREATE INDEX "email_events_campaign_id_idx" ON "email_events"("campaign_id");

-- CreateIndex
CREATE UNIQUE INDEX "email_suppression_entries_workspace_id_email_key" ON "email_suppression_entries"("workspace_id", "email");

-- CreateIndex
CREATE INDEX "autonomous_sdr_agents_workspace_id_idx" ON "autonomous_sdr_agents"("workspace_id");

-- CreateIndex
CREATE INDEX "sdr_lead_dossiers_agent_id_idx" ON "sdr_lead_dossiers"("agent_id");

-- CreateIndex
CREATE INDEX "sdr_lead_dossiers_status_idx" ON "sdr_lead_dossiers"("status");

-- CreateIndex
CREATE INDEX "processed_webhook_events_provider_event_id_idx" ON "processed_webhook_events"("provider", "event_id");

-- CreateIndex
CREATE UNIQUE INDEX "processed_webhook_events_provider_event_id_key" ON "processed_webhook_events"("provider", "event_id");

-- CreateIndex
CREATE INDEX "sending_domains_workspace_id_idx" ON "sending_domains"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "business_profiles_workspace_id_key" ON "business_profiles"("workspace_id");

-- CreateIndex
CREATE INDEX "writing_samples_profile_id_idx" ON "writing_samples"("profile_id");

-- CreateIndex
CREATE INDEX "campaign_drafts_workspace_id_idx" ON "campaign_drafts"("workspace_id");

-- CreateIndex
CREATE INDEX "reaction_rules_workspace_id_idx" ON "reaction_rules"("workspace_id");

-- CreateIndex
CREATE INDEX "reaction_rules_draft_id_idx" ON "reaction_rules"("draft_id");

-- CreateIndex
CREATE INDEX "campaign_emails_workspace_id_idx" ON "campaign_emails"("workspace_id");

-- CreateIndex
CREATE INDEX "campaign_emails_draft_id_idx" ON "campaign_emails"("draft_id");

-- CreateIndex
CREATE INDEX "recipient_states_workspace_id_idx" ON "recipient_states"("workspace_id");

-- CreateIndex
CREATE INDEX "recipient_states_draft_id_idx" ON "recipient_states"("draft_id");

-- CreateIndex
CREATE INDEX "recipient_states_contact_id_idx" ON "recipient_states"("contact_id");

-- CreateIndex
CREATE UNIQUE INDEX "recipient_states_workspace_id_draft_id_contact_id_key" ON "recipient_states"("workspace_id", "draft_id", "contact_id");

-- CreateIndex
CREATE INDEX "assistant_conversations_workspace_id_user_id_idx" ON "assistant_conversations"("workspace_id", "user_id");

-- CreateIndex
CREATE INDEX "assistant_conversations_workspace_id_updated_at_idx" ON "assistant_conversations"("workspace_id", "updated_at");

-- CreateIndex
CREATE INDEX "assistant_messages_conversation_id_created_at_idx" ON "assistant_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "assistant_messages_workspace_id_user_id_idx" ON "assistant_messages"("workspace_id", "user_id");

-- CreateIndex
CREATE INDEX "assistant_tool_calls_workspace_id_user_id_status_idx" ON "assistant_tool_calls"("workspace_id", "user_id", "status");

-- CreateIndex
CREATE INDEX "assistant_tool_calls_conversation_id_idx" ON "assistant_tool_calls"("conversation_id");

-- CreateIndex
CREATE UNIQUE INDEX "assistant_settings_workspace_id_user_id_key" ON "assistant_settings"("workspace_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "assistant_workspace_settings_workspace_id_key" ON "assistant_workspace_settings"("workspace_id");

-- CreateIndex
CREATE INDEX "assistant_usage_workspace_id_day_idx" ON "assistant_usage"("workspace_id", "day");

-- CreateIndex
CREATE UNIQUE INDEX "assistant_usage_workspace_id_user_id_day_key" ON "assistant_usage"("workspace_id", "user_id", "day");

-- CreateIndex
CREATE INDEX "assistant_memories_workspace_id_user_id_idx" ON "assistant_memories"("workspace_id", "user_id");

-- CreateIndex
CREATE INDEX "assistant_scheduled_tasks_workspace_id_user_id_idx" ON "assistant_scheduled_tasks"("workspace_id", "user_id");

-- CreateIndex
CREATE INDEX "assistant_scheduled_tasks_status_next_run_at_idx" ON "assistant_scheduled_tasks"("status", "next_run_at");

-- CreateIndex
CREATE INDEX "assistant_task_runs_workspace_id_task_id_idx" ON "assistant_task_runs"("workspace_id", "task_id");

-- CreateIndex
CREATE INDEX "assistant_projects_workspace_id_user_id_idx" ON "assistant_projects"("workspace_id", "user_id");

-- CreateIndex
CREATE INDEX "assistant_projects_workspace_id_visibility_idx" ON "assistant_projects"("workspace_id", "visibility");

-- CreateIndex
CREATE INDEX "assistant_project_files_workspace_id_project_id_idx" ON "assistant_project_files"("workspace_id", "project_id");

-- CreateIndex
CREATE INDEX "assistant_project_links_workspace_id_project_id_idx" ON "assistant_project_links"("workspace_id", "project_id");

-- CreateIndex
CREATE UNIQUE INDEX "landing_pages_slug_key" ON "landing_pages"("slug");

-- CreateIndex
CREATE INDEX "landing_pages_workspace_id_idx" ON "landing_pages"("workspace_id");

-- CreateIndex
CREATE INDEX "landing_page_views_workspace_id_idx" ON "landing_page_views"("workspace_id");

-- CreateIndex
CREATE INDEX "landing_page_views_page_id_viewed_at_idx" ON "landing_page_views"("page_id", "viewed_at");

-- CreateIndex
CREATE INDEX "form_responses_workspace_id_idx" ON "form_responses"("workspace_id");

-- CreateIndex
CREATE INDEX "form_responses_page_id_submitted_at_idx" ON "form_responses"("page_id", "submitted_at");

-- CreateIndex
CREATE INDEX "form_responses_funnel_step_id_submitted_at_idx" ON "form_responses"("funnel_step_id", "submitted_at");

-- CreateIndex
CREATE UNIQUE INDEX "funnels_slug_key" ON "funnels"("slug");

-- CreateIndex
CREATE INDEX "funnels_workspace_id_idx" ON "funnels"("workspace_id");

-- CreateIndex
CREATE INDEX "funnel_steps_workspace_id_idx" ON "funnel_steps"("workspace_id");

-- CreateIndex
CREATE INDEX "funnel_steps_funnel_id_position_idx" ON "funnel_steps"("funnel_id", "position");

-- CreateIndex
CREATE INDEX "funnel_step_views_workspace_id_idx" ON "funnel_step_views"("workspace_id");

-- CreateIndex
CREATE INDEX "funnel_step_views_funnel_id_step_id_idx" ON "funnel_step_views"("funnel_id", "step_id");

-- CreateIndex
CREATE UNIQUE INDEX "capture_sources_public_key_key" ON "capture_sources"("public_key");

-- CreateIndex
CREATE UNIQUE INDEX "capture_sources_slug_key" ON "capture_sources"("slug");

-- CreateIndex
CREATE INDEX "capture_sources_workspace_id_kind_idx" ON "capture_sources"("workspace_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "capture_events_dedupe_key_key" ON "capture_events"("dedupe_key");

-- CreateIndex
CREATE INDEX "capture_events_workspace_id_created_at_idx" ON "capture_events"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "capture_events_capture_source_id_status_idx" ON "capture_events"("capture_source_id", "status");

-- CreateIndex
CREATE INDEX "capture_events_identity_key_created_at_idx" ON "capture_events"("identity_key", "created_at");

-- CreateIndex
CREATE INDEX "feedback_items_workspace_id_created_at_idx" ON "feedback_items"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "feedback_items_contact_id_idx" ON "feedback_items"("contact_id");

-- CreateIndex
CREATE INDEX "feedback_items_company_id_idx" ON "feedback_items"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "access_links_token_hash_key" ON "access_links"("token_hash");

-- CreateIndex
CREATE INDEX "access_links_status_created_at_idx" ON "access_links"("status", "created_at");

-- CreateIndex
CREATE INDEX "workspace_access_grants_workspace_id_status_idx" ON "workspace_access_grants"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "workspace_access_grants_owner_id_status_idx" ON "workspace_access_grants"("owner_id", "status");

-- CreateIndex
CREATE INDEX "workspace_access_grants_status_ends_at_idx" ON "workspace_access_grants"("status", "ends_at");

-- CreateIndex
CREATE INDEX "access_audit_events_workspace_id_created_at_idx" ON "access_audit_events"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "access_audit_events_access_link_id_created_at_idx" ON "access_audit_events"("access_link_id", "created_at");

-- CreateIndex
CREATE INDEX "access_audit_events_grant_id_created_at_idx" ON "access_audit_events"("grant_id", "created_at");

-- CreateIndex
CREATE INDEX "access_audit_events_created_at_idx" ON "access_audit_events"("created_at");

-- AddForeignKey
ALTER TABLE "ai_actions" ADD CONSTRAINT "ai_actions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_autonomy_grants" ADD CONSTRAINT "agent_autonomy_grants_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_conversations" ADD CONSTRAINT "agent_conversations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_conversation_messages" ADD CONSTRAINT "agent_conversation_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "agent_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_audit_logs" ADD CONSTRAINT "agent_audit_logs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_memories" ADD CONSTRAINT "agent_memories_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_token_usage" ADD CONSTRAINT "agent_token_usage_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_channels" ADD CONSTRAINT "inbox_channels_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_channel_agents" ADD CONSTRAINT "inbox_channel_agents_inbox_channel_id_fkey" FOREIGN KEY ("inbox_channel_id") REFERENCES "inbox_channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_labels" ADD CONSTRAINT "inbox_labels_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_teams" ADD CONSTRAINT "inbox_teams_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_team_members" ADD CONSTRAINT "inbox_team_members_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "inbox_teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canned_responses" ADD CONSTRAINT "canned_responses_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_contacts" ADD CONSTRAINT "inbox_contacts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_conversations" ADD CONSTRAINT "inbox_conversations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_conversations" ADD CONSTRAINT "inbox_conversations_inbox_channel_id_fkey" FOREIGN KEY ("inbox_channel_id") REFERENCES "inbox_channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_conversations" ADD CONSTRAINT "inbox_conversations_inbox_contact_id_fkey" FOREIGN KEY ("inbox_contact_id") REFERENCES "inbox_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_conversations" ADD CONSTRAINT "inbox_conversations_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "inbox_teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_messages" ADD CONSTRAINT "inbox_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "inbox_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_conversation_labels" ADD CONSTRAINT "inbox_conversation_labels_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "inbox_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_conversation_labels" ADD CONSTRAINT "inbox_conversation_labels_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "inbox_labels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_conversation_participants" ADD CONSTRAINT "inbox_conversation_participants_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "inbox_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_mentions" ADD CONSTRAINT "inbox_mentions_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "inbox_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_agent_signatures" ADD CONSTRAINT "inbox_agent_signatures_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_invites" ADD CONSTRAINT "workspace_invites_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agents" ADD CONSTRAINT "agents_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_run_steps" ADD CONSTRAINT "agent_run_steps_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "agent_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_ad_lead_id_fkey" FOREIGN KEY ("ad_lead_id") REFERENCES "ad_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "companies" ADD CONSTRAINT "companies_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deals" ADD CONSTRAINT "deals_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deals" ADD CONSTRAINT "deals_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deals" ADD CONSTRAINT "deals_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deals" ADD CONSTRAINT "deals_pipeline_stage_id_fkey" FOREIGN KEY ("pipeline_stage_id") REFERENCES "pipeline_stages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_connections" ADD CONSTRAINT "channel_connections_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_capture_source_id_fkey" FOREIGN KEY ("capture_source_id") REFERENCES "capture_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_capture_event_id_fkey" FOREIGN KEY ("capture_event_id") REFERENCES "capture_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_messages" ADD CONSTRAINT "conversation_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_events" ADD CONSTRAINT "contact_events_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_events" ADD CONSTRAINT "company_events_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_documents" ADD CONSTRAINT "crm_documents_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_settings" ADD CONSTRAINT "crm_settings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bulk_actions" ADD CONSTRAINT "bulk_actions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipelines" ADD CONSTRAINT "pipelines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_stages" ADD CONSTRAINT "pipeline_stages_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "pipelines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "smart_lists" ADD CONSTRAINT "smart_lists_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "smart_list_items" ADD CONSTRAINT "smart_list_items_smart_list_id_fkey" FOREIGN KEY ("smart_list_id") REFERENCES "smart_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "smart_list_items" ADD CONSTRAINT "smart_list_items_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_fields" ADD CONSTRAINT "custom_fields_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tags" ADD CONSTRAINT "tags_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "won_lost_reasons" ADD CONSTRAINT "won_lost_reasons_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "won_lost_reasons" ADD CONSTRAINT "won_lost_reasons_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "pipelines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_line_items" ADD CONSTRAINT "opportunity_line_items_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_activity_logs" ADD CONSTRAINT "opportunity_activity_logs_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_activity_logs" ADD CONSTRAINT "opportunity_activity_logs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_saved_views" ADD CONSTRAINT "opportunity_saved_views_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_saved_views" ADD CONSTRAINT "opportunity_saved_views_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "pipelines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_relations" ADD CONSTRAINT "contact_relations_source_contact_id_fkey" FOREIGN KEY ("source_contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_relations" ADD CONSTRAINT "contact_relations_target_contact_id_fkey" FOREIGN KEY ("target_contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_folders" ADD CONSTRAINT "automation_folders_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_tables" ADD CONSTRAINT "automation_tables_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_table_fields" ADD CONSTRAINT "automation_table_fields_table_id_fkey" FOREIGN KEY ("table_id") REFERENCES "automation_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_table_records" ADD CONSTRAINT "automation_table_records_table_id_fkey" FOREIGN KEY ("table_id") REFERENCES "automation_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_releases" ADD CONSTRAINT "automation_releases_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "native_workflow_definitions" ADD CONSTRAINT "native_workflow_definitions_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_credentials" ADD CONSTRAINT "workflow_credentials_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_schedules" ADD CONSTRAINT "workflow_schedules_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_schedules" ADD CONSTRAINT "workflow_schedules_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_webhooks" ADD CONSTRAINT "workflow_webhooks_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_webhooks" ADD CONSTRAINT "workflow_webhooks_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_trigger_subscriptions" ADD CONSTRAINT "crm_trigger_subscriptions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_trigger_subscriptions" ADD CONSTRAINT "crm_trigger_subscriptions_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_accounts" ADD CONSTRAINT "ad_accounts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_campaigns" ADD CONSTRAINT "ad_campaigns_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_campaigns" ADD CONSTRAINT "ad_campaigns_ad_account_id_fkey" FOREIGN KEY ("ad_account_id") REFERENCES "ad_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_metric_snapshots" ADD CONSTRAINT "ad_metric_snapshots_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "ad_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_leads" ADD CONSTRAINT "ad_leads_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_leads" ADD CONSTRAINT "ad_leads_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "ad_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_workspace_settings" ADD CONSTRAINT "ad_workspace_settings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_generation_jobs" ADD CONSTRAINT "lead_generation_jobs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "lead_generation_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_lead_history" ADD CONSTRAINT "user_lead_history_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_lead_quotas" ADD CONSTRAINT "daily_lead_quotas_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "help_center_portals" ADD CONSTRAINT "help_center_portals_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "help_center_categories" ADD CONSTRAINT "help_center_categories_portal_id_fkey" FOREIGN KEY ("portal_id") REFERENCES "help_center_portals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "help_center_articles" ADD CONSTRAINT "help_center_articles_portal_id_fkey" FOREIGN KEY ("portal_id") REFERENCES "help_center_portals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "help_center_articles" ADD CONSTRAINT "help_center_articles_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "help_center_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_segments" ADD CONSTRAINT "contact_segments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_campaigns" ADD CONSTRAINT "inbox_campaigns_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_campaigns" ADD CONSTRAINT "inbox_campaigns_inbox_channel_id_fkey" FOREIGN KEY ("inbox_channel_id") REFERENCES "inbox_channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_lists" ADD CONSTRAINT "email_lists_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_list_memberships" ADD CONSTRAINT "contact_list_memberships_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_list_memberships" ADD CONSTRAINT "contact_list_memberships_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_list_memberships" ADD CONSTRAINT "contact_list_memberships_list_id_fkey" FOREIGN KEY ("list_id") REFERENCES "email_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_segments" ADD CONSTRAINT "email_segments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_templates" ADD CONSTRAINT "email_templates_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_campaigns" ADD CONSTRAINT "email_campaigns_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_recipients" ADD CONSTRAINT "campaign_recipients_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "email_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_recipients" ADD CONSTRAINT "campaign_recipients_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_recipients" ADD CONSTRAINT "campaign_recipients_channel_connection_id_fkey" FOREIGN KEY ("channel_connection_id") REFERENCES "channel_connections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_automations" ADD CONSTRAINT "email_automations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_enrollments" ADD CONSTRAINT "automation_enrollments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_enrollments" ADD CONSTRAINT "automation_enrollments_automation_id_fkey" FOREIGN KEY ("automation_id") REFERENCES "email_automations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_enrollments" ADD CONSTRAINT "automation_enrollments_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_events" ADD CONSTRAINT "email_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_events" ADD CONSTRAINT "email_events_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_suppression_entries" ADD CONSTRAINT "email_suppression_entries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "autonomous_sdr_agents" ADD CONSTRAINT "autonomous_sdr_agents_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sdr_lead_dossiers" ADD CONSTRAINT "sdr_lead_dossiers_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "autonomous_sdr_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sending_domains" ADD CONSTRAINT "sending_domains_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_profiles" ADD CONSTRAINT "business_profiles_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "writing_samples" ADD CONSTRAINT "writing_samples_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "business_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_drafts" ADD CONSTRAINT "campaign_drafts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reaction_rules" ADD CONSTRAINT "reaction_rules_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reaction_rules" ADD CONSTRAINT "reaction_rules_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "campaign_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_emails" ADD CONSTRAINT "campaign_emails_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_emails" ADD CONSTRAINT "campaign_emails_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "campaign_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_emails" ADD CONSTRAINT "campaign_emails_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "email_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipient_states" ADD CONSTRAINT "recipient_states_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipient_states" ADD CONSTRAINT "recipient_states_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "campaign_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipient_states" ADD CONSTRAINT "recipient_states_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_conversations" ADD CONSTRAINT "assistant_conversations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_messages" ADD CONSTRAINT "assistant_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "assistant_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_tool_calls" ADD CONSTRAINT "assistant_tool_calls_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_tool_calls" ADD CONSTRAINT "assistant_tool_calls_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "assistant_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_settings" ADD CONSTRAINT "assistant_settings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_workspace_settings" ADD CONSTRAINT "assistant_workspace_settings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_usage" ADD CONSTRAINT "assistant_usage_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_memories" ADD CONSTRAINT "assistant_memories_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_scheduled_tasks" ADD CONSTRAINT "assistant_scheduled_tasks_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_task_runs" ADD CONSTRAINT "assistant_task_runs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_task_runs" ADD CONSTRAINT "assistant_task_runs_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "assistant_scheduled_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_projects" ADD CONSTRAINT "assistant_projects_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_project_files" ADD CONSTRAINT "assistant_project_files_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "assistant_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_project_links" ADD CONSTRAINT "assistant_project_links_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "assistant_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "landing_page_views" ADD CONSTRAINT "landing_page_views_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "landing_page_views" ADD CONSTRAINT "landing_page_views_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "landing_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_responses" ADD CONSTRAINT "form_responses_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_responses" ADD CONSTRAINT "form_responses_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "landing_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_responses" ADD CONSTRAINT "form_responses_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_responses" ADD CONSTRAINT "form_responses_funnel_id_fkey" FOREIGN KEY ("funnel_id") REFERENCES "funnels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_responses" ADD CONSTRAINT "form_responses_funnel_step_id_fkey" FOREIGN KEY ("funnel_step_id") REFERENCES "funnel_steps"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnels" ADD CONSTRAINT "funnels_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_steps" ADD CONSTRAINT "funnel_steps_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_steps" ADD CONSTRAINT "funnel_steps_funnel_id_fkey" FOREIGN KEY ("funnel_id") REFERENCES "funnels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_steps" ADD CONSTRAINT "funnel_steps_landing_page_id_fkey" FOREIGN KEY ("landing_page_id") REFERENCES "landing_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_steps" ADD CONSTRAINT "funnel_steps_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "email_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_step_views" ADD CONSTRAINT "funnel_step_views_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_step_views" ADD CONSTRAINT "funnel_step_views_funnel_id_fkey" FOREIGN KEY ("funnel_id") REFERENCES "funnels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funnel_step_views" ADD CONSTRAINT "funnel_step_views_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "funnel_steps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capture_sources" ADD CONSTRAINT "capture_sources_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_capture_source_id_fkey" FOREIGN KEY ("capture_source_id") REFERENCES "capture_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_items" ADD CONSTRAINT "feedback_items_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_items" ADD CONSTRAINT "feedback_items_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_items" ADD CONSTRAINT "feedback_items_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_access_grants" ADD CONSTRAINT "workspace_access_grants_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_access_grants" ADD CONSTRAINT "workspace_access_grants_access_link_id_fkey" FOREIGN KEY ("access_link_id") REFERENCES "access_links"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_audit_events" ADD CONSTRAINT "access_audit_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_audit_events" ADD CONSTRAINT "access_audit_events_access_link_id_fkey" FOREIGN KEY ("access_link_id") REFERENCES "access_links"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_audit_events" ADD CONSTRAINT "access_audit_events_grant_id_fkey" FOREIGN KEY ("grant_id") REFERENCES "workspace_access_grants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

