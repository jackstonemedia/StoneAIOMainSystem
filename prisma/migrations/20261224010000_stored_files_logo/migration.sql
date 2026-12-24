-- Binary file storage + workspace logo (Step 5.4), 2026-12-24.
-- Additive + idempotent: safe to run twice, safe on a DB built directly
-- from schema (rebuild-dev-db). Bytes live in the storage driver
-- (S3-compatible bucket / local disk); stored_files is the
-- authorization record. workspaces.logo_stored_file_id points at the
-- current logo row (plain column, no FK — replaced logos are deleted
-- by the files route, which clears/repoints the column first).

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

CREATE INDEX IF NOT EXISTS "stored_files_workspace_id_purpose_idx"
    ON "stored_files" ("workspace_id", "purpose");
CREATE INDEX IF NOT EXISTS "stored_files_entity_type_entity_id_idx"
    ON "stored_files" ("entity_type", "entity_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'stored_files_workspace_id_fkey'
  ) THEN
    ALTER TABLE "stored_files"
      ADD CONSTRAINT "stored_files_workspace_id_fkey"
      FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "logo_stored_file_id" TEXT;
