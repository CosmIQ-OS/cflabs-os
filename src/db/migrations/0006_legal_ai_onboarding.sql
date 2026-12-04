-- 0006_legal_ai_onboarding.sql: Legal AI Customer Onboarding Gate
-- Strictly inside `core` schema (zero references to `pricing`).

-- 1. Normalize existing gstin_text values before adding partial unique index
UPDATE core.customers
SET gstin_text = NULL
WHERE gstin_text IS NOT NULL AND TRIM(gstin_text) = '';

UPDATE core.customers
SET gstin_text = UPPER(TRIM(gstin_text))
WHERE gstin_text IS NOT NULL;

-- 2. Track Customers awaiting manual Lab staff review (e.g., Unregistered / No-GSTIN path)
ALTER TABLE core.customers
  ADD COLUMN IF NOT EXISTS awaiting_staff_review BOOLEAN NOT NULL DEFAULT FALSE;

-- 3. Enforce per-Lab uniqueness on normalized GSTIN when present (R12)
CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_lab_gstin_unique
  ON core.customers (lab_id, UPPER(TRIM(gstin_text)))
  WHERE gstin_text IS NOT NULL AND TRIM(gstin_text) <> '';

-- 4. Persist per-Conversation onboarding progress, retry count, and opening enquiry (R5.3, R6, R9)
ALTER TABLE core.conversations
  ADD COLUMN IF NOT EXISTS onboarding_state JSONB;
