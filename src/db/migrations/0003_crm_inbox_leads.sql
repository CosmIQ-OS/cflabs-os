-- 0003_crm_inbox_leads.sql: Customers, Contacts, Conversations, Messages, and Progressive Leads

CREATE TABLE IF NOT EXISTS core.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  source_id TEXT,
  company_name TEXT NOT NULL,
  gstin_text TEXT,
  status TEXT NOT NULL DEFAULT 'unconfirmed' CHECK (status IN ('confirmed', 'unconfirmed')),
  tags TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_lab_source_id
  ON core.customers(lab_id, source_id)
  WHERE source_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS core.contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES core.customers(id) ON DELETE CASCADE,
  source_id TEXT,
  name TEXT NOT NULL,
  phone_e164 TEXT,
  email TEXT,
  whatsapp_consent TEXT NOT NULL DEFAULT 'unknown' CHECK (whatsapp_consent IN ('opted_in', 'opted_out', 'unknown')),
  whatsapp_consent_at TIMESTAMPTZ,
  email_consent TEXT NOT NULL DEFAULT 'unknown' CHECK (email_consent IN ('opted_in', 'opted_out', 'unknown')),
  email_consent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contacts_lab_phone ON core.contacts(lab_id, phone_e164) WHERE phone_e164 IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_lab_email ON core.contacts(lab_id, email) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS core.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES core.contacts(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email', 'web_simulator')),
  owner TEXT NOT NULL DEFAULT 'ai' CHECK (owner IN ('ai', 'human', 'escalated')),
  escalation_reason TEXT,
  price_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  last_customer_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  taken_over_at TIMESTAMPTZ,
  taken_over_by UUID REFERENCES core.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_lab_updated ON core.conversations(lab_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS core.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES core.conversations(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  author_type TEXT NOT NULL CHECK (author_type IN ('contact', 'ai', 'staff', 'campaign')),
  author_user_id UUID REFERENCES core.users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  template_name TEXT,
  external_message_id TEXT,
  email_message_id TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'delivered' CHECK (delivery_status IN ('queued', 'sent', 'delivered', 'read', 'failed')),
  delivery_error TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_dedupe
  ON core.messages(lab_id, conversation_id, external_message_id)
  WHERE external_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON core.messages(conversation_id, created_at ASC);

CREATE TABLE IF NOT EXISTS core.leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES core.labs(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES core.conversations(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES core.customers(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES core.contacts(id) ON DELETE CASCADE,
  service_id UUID REFERENCES core.services(id) ON DELETE SET NULL,
  requested_service_text TEXT,
  status TEXT NOT NULL DEFAULT 'Partial' CHECK (status IN ('Partial', 'New', 'Follow-up', 'Won', 'Lost', 'Unsupported')),
  intake_answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  assigned_user_id UUID REFERENCES core.users(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  source_channel TEXT NOT NULL CHECK (source_channel IN ('whatsapp', 'email', 'web_simulator')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (lab_id, conversation_id)
);

CREATE INDEX IF NOT EXISTS idx_leads_lab_status ON core.leads(lab_id, status, updated_at DESC);

-- Row-Level Security (RLS) on all new Lab-scoped tables
ALTER TABLE core.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.customers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_isolation_customers ON core.customers;
CREATE POLICY lab_isolation_customers ON core.customers
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

ALTER TABLE core.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.contacts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_isolation_contacts ON core.contacts;
CREATE POLICY lab_isolation_contacts ON core.contacts
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

ALTER TABLE core.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.conversations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_isolation_conversations ON core.conversations;
CREATE POLICY lab_isolation_conversations ON core.conversations
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

ALTER TABLE core.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.messages FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_isolation_messages ON core.messages;
CREATE POLICY lab_isolation_messages ON core.messages
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

ALTER TABLE core.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.leads FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_isolation_leads ON core.leads;
CREATE POLICY lab_isolation_leads ON core.leads
  USING (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid)
  WITH CHECK (lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid);

-- Explicit grants to cflabs_app_role (core ONLY)
GRANT SELECT, INSERT, UPDATE, DELETE ON
  core.customers,
  core.contacts,
  core.conversations,
  core.messages,
  core.leads
TO cflabs_app_role;
