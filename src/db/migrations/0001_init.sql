-- 0001_init.sql: Base Plan v1 Foundation, Pricing Firewall, and Multi-Lab RLS

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Separate schemas: `core` (Base Plan) vs `pricing` (Pro Plan Pricing Firewall)
CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS pricing;

-- Lock down `pricing` schema from PUBLIC and from `cflabs_app_role`
REVOKE ALL ON SCHEMA pricing FROM PUBLIC;
REVOKE ALL ON SCHEMA pricing FROM cflabs_app_role;

-- 2. Identity & Multi-Lab Tenancy Tables
CREATE TABLE IF NOT EXISTS core.labs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  idle_handback_hours INTEGER NOT NULL DEFAULT 24 CHECK (idle_handback_hours > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS core.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID REFERENCES core.labs(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('cosmiq_operator', 'lab_admin', 'sales', 'marketing')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_lab_required_for_lab_roles CHECK (
    role = 'cosmiq_operator' OR lab_id IS NOT NULL
  )
);

CREATE TABLE IF NOT EXISTS core.sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,
  active_lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON core.sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON core.sessions(expires_at);

CREATE TABLE IF NOT EXISTS core.lab_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('meta_whatsapp', 'brevo')),
  encrypted_config TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (lab_id, provider)
);

CREATE TABLE IF NOT EXISTS core.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES core.users(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_lab_created ON core.audit_logs(lab_id, created_at DESC);

-- 3. Row-Level Security (RLS) for Lab-scoped tables
ALTER TABLE core.lab_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.lab_credentials FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lab_isolation_lab_credentials ON core.lab_credentials;
CREATE POLICY lab_isolation_lab_credentials ON core.lab_credentials
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

ALTER TABLE core.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lab_isolation_audit_logs ON core.audit_logs;
CREATE POLICY lab_isolation_audit_logs ON core.audit_logs
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

-- 4. Least-privilege grants for `cflabs_app_role` (core ONLY, zero pricing access)
GRANT USAGE ON SCHEMA core TO cflabs_app_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA core TO cflabs_app_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA core
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cflabs_app_role;
