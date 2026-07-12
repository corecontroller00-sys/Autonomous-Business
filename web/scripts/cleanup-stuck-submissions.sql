-- cleanup-stuck-submissions.sql
-- Run against AutonomousBusiness database on supabase-db container
-- Fixes submissions stuck in 'processing' due to n8n error handling bug

BEGIN;

-- 1. Mark stuck processing submissions as failed
UPDATE submissions
SET status = 'failed',
    status_reason = 'Stuck in processing — n8n error handling bug (continueErrorOutput routed to error key instead of main[1])',
    processing_completed_at = NOW()
WHERE status = 'processing'
  AND processing_started_at < NOW() - INTERVAL '10 minutes';

-- 2. Remove duplicate source_documents (keep newest per submission_id)
DELETE FROM source_documents
WHERE id NOT IN (
  SELECT DISTINCT ON (submission_id) id
  FROM source_documents
  ORDER BY submission_id, created_at DESC
);

-- 3. Log the cleanup in audit_log
INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, metadata)
SELECT 'batch_cleanup', 'submission', id, 'ingest', 'admin',
       jsonb_build_object('reason', 'n8n error handling fix — stuck processing cleanup')
FROM submissions
WHERE status = 'failed'
  AND status_reason LIKE 'Stuck in processing%';

COMMIT;
