-- 0005_sync.sql: Data Sync Runs with Row-Level Error Diagnostics

CREATE TABLE IF NOT EXISTS core.sync_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('csv', 'excel', 'aws_s3', 'aws_rds')),
  target_entity TEXT NOT NULL CHECK (target_entity IN ('customers', 'services')),
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'completed_with_errors', 'failed')),
  imported_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  row_errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_by UUID REFERENCES core.users(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sync_runs_lab_started ON core.sync_runs(lab_id, started_at DESC);

ALTER TABLE core.sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.sync_runs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_isolation_sync_runs ON core.sync_runs;
CREATE POLICY lab_isolation_sync_runs ON core.sync_runs
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON core.sync_runs TO cflabs_app_role;
