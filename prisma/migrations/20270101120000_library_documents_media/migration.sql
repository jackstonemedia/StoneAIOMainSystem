-- Library (2027-01-01): documents + media storage organization.
-- Additive + idempotent: safe to re-run, existing rows untouched.
-- stored_files normally exists (Step 5.4); create-if-missing keeps dev DBs
-- rebuilt from baseline working. No-op where the table already exists.
CREATE TABLE IF NOT EXISTS "stored_files" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "uploaded_by" TEXT NOT NULL,
  "purpose" TEXT NOT NULL DEFAULT 'document',
  "entity_type" TEXT,
  "entity_id" TEXT,
  "file_name" TEXT NOT NULL,
  "mime_type" TEXT NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "storage_key" TEXT NOT NULL,
  "driver" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stored_files_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "stored_files_workspace_id_purpose_idx" ON "stored_files"("workspace_id", "purpose");
CREATE INDEX IF NOT EXISTS "stored_files_entity_type_entity_id_idx" ON "stored_files"("entity_type", "entity_id");
DO $$ BEGIN
  ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_workspace_id_fkey"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "library_folders" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'documents',
  "created_by" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "library_folders_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "library_folders_workspace_id_kind_idx" ON "library_folders"("workspace_id", "kind");

ALTER TABLE "crm_documents" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'doc';
ALTER TABLE "crm_documents" ADD COLUMN IF NOT EXISTS "folder_id" TEXT;
ALTER TABLE "crm_documents" ADD COLUMN IF NOT EXISTS "is_favorite" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "crm_documents" ADD COLUMN IF NOT EXISTS "tags_json" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "crm_documents" ADD COLUMN IF NOT EXISTS "visibility" TEXT NOT NULL DEFAULT 'workspace';
ALTER TABLE "crm_documents" ADD COLUMN IF NOT EXISTS "shared_with_json" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "crm_documents" ADD COLUMN IF NOT EXISTS "share_token_hash" TEXT;
ALTER TABLE "crm_documents" ADD COLUMN IF NOT EXISTS "share_created_at" TIMESTAMP(3);
ALTER TABLE "crm_documents" ADD COLUMN IF NOT EXISTS "stored_file_id" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "crm_documents_stored_file_id_key" ON "crm_documents"("stored_file_id");
CREATE INDEX IF NOT EXISTS "crm_documents_share_token_hash_idx" ON "crm_documents"("share_token_hash");

ALTER TABLE "stored_files" ADD COLUMN IF NOT EXISTS "folder_id" TEXT;
ALTER TABLE "stored_files" ADD COLUMN IF NOT EXISTS "is_favorite" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "stored_files" ADD COLUMN IF NOT EXISTS "tags_json" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "stored_files" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

DO $$ BEGIN
  ALTER TABLE "library_folders" ADD CONSTRAINT "library_folders_workspace_id_fkey"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "crm_documents" ADD CONSTRAINT "crm_documents_folder_id_fkey"
    FOREIGN KEY ("folder_id") REFERENCES "library_folders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "crm_documents" ADD CONSTRAINT "crm_documents_stored_file_id_fkey"
    FOREIGN KEY ("stored_file_id") REFERENCES "stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_folder_id_fkey"
    FOREIGN KEY ("folder_id") REFERENCES "library_folders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
