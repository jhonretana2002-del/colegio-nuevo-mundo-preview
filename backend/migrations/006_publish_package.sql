-- statement
ALTER TABLE publish_jobs
  ADD COLUMN IF NOT EXISTS release_id CHAR(64) NULL AFTER revision_id,
  ADD COLUMN IF NOT EXISTS content_sha256 CHAR(64) NULL AFTER release_id,
  ADD COLUMN IF NOT EXISTS document_version BIGINT UNSIGNED NULL AFTER content_sha256;
