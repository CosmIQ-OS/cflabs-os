-- 0004_marketing.sql: Templates, Campaigns, and Per-Recipient Delivery Tracking

CREATE TABLE IF NOT EXISTS core.templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  external_template_id TEXT,
  name TEXT NOT NULL,
  subject TEXT,
  body TEXT NOT NULL,
  variables TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
  approval_status TEXT NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('approved', 'pending', 'draft')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_templates_lab_channel ON core.templates(lab_id, channel);

CREATE TABLE IF NOT EXISTS core.campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  template_id UUID NOT NULL REFERENCES core.templates(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  custom_content JSONB NOT NULL DEFAULT '{}'::jsonb,
  audience_filter JSONB NOT NULL DEFAULT '{}'::jsonb,
  scheduled_at TIMESTAMPTZ,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'sending', 'completed', 'partially_failed')),
  opted_in_count INTEGER NOT NULL DEFAULT 0,
  excluded_opt_out_count INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES core.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (lab_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_campaigns_lab_created ON core.campaigns(lab_id, created_at DESC);

CREATE TABLE IF NOT EXISTS core.campaign_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  campaign_id UUID NOT NULL REFERENCES core.campaigns(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES core.contacts(id) ON DELETE CASCADE,
  delivery_status TEXT NOT NULL DEFAULT 'queued' CHECK (
    delivery_status IN ('queued', 'sent', 'delivered', 'opened', 'clicked', 'replied', 'failed', 'skipped_opt_out')
  ),
  external_message_id TEXT,
  error_message TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (campaign_id, contact_id)
);

CREATE INDEX IF NOT EXISTS idx_campaign_recipients_campaign ON core.campaign_recipients(campaign_id, delivery_status);

-- Row-Level Security (RLS)
ALTER TABLE core.templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.templates FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_isolation_templates ON core.templates;
CREATE POLICY lab_isolation_templates ON core.templates
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

ALTER TABLE core.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.campaigns FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_isolation_campaigns ON core.campaigns;
CREATE POLICY lab_isolation_campaigns ON core.campaigns
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

ALTER TABLE core.campaign_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.campaign_recipients FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_isolation_campaign_recipients ON core.campaign_recipients;
CREATE POLICY lab_isolation_campaign_recipients ON core.campaign_recipients
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

-- Explicit grants to cflabs_app_role (core ONLY)
GRANT SELECT, INSERT, UPDATE, DELETE ON
  core.templates,
  core.campaigns,
  core.campaign_recipients
TO cflabs_app_role;
