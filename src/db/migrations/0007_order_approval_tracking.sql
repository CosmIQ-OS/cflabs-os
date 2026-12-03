-- 0007_order_approval_tracking.sql
-- Adds HITL approval, follow-up, and payment tracking to orders (leads).

ALTER TABLE core.leads
  ADD COLUMN IF NOT EXISTS approval_gate TEXT,
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS approval_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approval_decided_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approval_decided_by UUID REFERENCES core.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'not_requested',
  ADD COLUMN IF NOT EXISTS payment_amount INTEGER,
  ADD COLUMN IF NOT EXISTS payment_reference TEXT,
  ADD COLUMN IF NOT EXISTS follow_up_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS follow_up_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_follow_up_at TIMESTAMPTZ;

DO $$
BEGIN
  ALTER TABLE core.leads
    ADD CONSTRAINT leads_approval_gate_check
    CHECK (approval_gate IS NULL OR approval_gate IN ('H1', 'H2', 'H3', 'H4', 'H5'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE core.leads
    ADD CONSTRAINT leads_approval_status_check
    CHECK (approval_status IN ('none', 'pending', 'approved', 'rejected'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE core.leads
    ADD CONSTRAINT leads_payment_status_check
    CHECK (payment_status IN ('not_requested', 'pending', 'paid', 'failed', 'refunded'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_leads_lab_approval_status
  ON core.leads(lab_id, approval_status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_lab_payment_status
  ON core.leads(lab_id, payment_status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_lab_follow_up_at
  ON core.leads(lab_id, follow_up_at);
