-- 0002_catalog.sql: Services (with configurable IntakeQuestion[]) and Knowledge Base (FAQs + Docs)

CREATE TABLE IF NOT EXISTS core.services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  source_id TEXT,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  description TEXT NOT NULL DEFAULT '',
  accepted_sample_types TEXT NOT NULL DEFAULT '',
  sample_quantity TEXT NOT NULL DEFAULT '',
  standards TEXT NOT NULL DEFAULT '',
  turnaround_time TEXT NOT NULL DEFAULT '',
  intake_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_services_lab_source_id
  ON core.services(lab_id, source_id)
  WHERE source_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_services_lab_active ON core.services(lab_id, active);

CREATE TABLE IF NOT EXISTS core.knowledge_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('faq', 'document')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  source_filename TEXT,
  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(content, '')), 'B')
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_entries_lab ON core.knowledge_entries(lab_id, kind);
CREATE INDEX IF NOT EXISTS idx_knowledge_entries_search ON core.knowledge_entries USING GIN(search_vector);

-- Row-Level Security (RLS) for Lab isolation
ALTER TABLE core.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.services FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lab_isolation_services ON core.services;
CREATE POLICY lab_isolation_services ON core.services
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

ALTER TABLE core.knowledge_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.knowledge_entries FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lab_isolation_knowledge_entries ON core.knowledge_entries;
CREATE POLICY lab_isolation_knowledge_entries ON core.knowledge_entries
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

-- Explicit grants to cflabs_app_role (core ONLY)
GRANT SELECT, INSERT, UPDATE, DELETE ON core.services TO cflabs_app_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON core.knowledge_entries TO cflabs_app_role;
