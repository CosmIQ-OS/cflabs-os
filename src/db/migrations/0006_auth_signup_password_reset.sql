-- 0006_auth_signup_password_reset.sql
-- Self-service signup sessions are stored in core.sessions. This migration adds
-- short-lived, single-use password reset tokens (stored only as SHA-256 hashes).

CREATE TABLE IF NOT EXISTS core.password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id
  ON core.password_reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires_at
  ON core.password_reset_tokens(expires_at);

-- Explicit runtime grants (the table is pre-auth, so it is intentionally not RLS-scoped).
GRANT SELECT, INSERT, UPDATE, DELETE ON core.password_reset_tokens TO cflabs_app_role;
