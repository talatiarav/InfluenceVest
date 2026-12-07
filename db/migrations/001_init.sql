-- InfluenceVest: schema used by the running services.
-- Applied by db/migrate.mjs (tracked in schema_migrations). Safe to re-run.

-- ── OAuth service ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS instagram_tokens (
  influencer_id      TEXT PRIMARY KEY,
  instagram_user_id  TEXT NOT NULL,
  username           TEXT NOT NULL,
  encrypted_token    TEXT NOT NULL,          -- AES-256-GCM: iv:authTag:ciphertext (hex)
  expires_at         TIMESTAMPTZ NOT NULL,
  connected_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_instagram_tokens_expires_at ON instagram_tokens (expires_at);

-- One-time CSRF state tokens for the OAuth redirect (survive restarts, expire in 10 min).
CREATE TABLE IF NOT EXISTS oauth_states (
  state          TEXT PRIMARY KEY,
  influencer_id  TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Brand pipeline ──────────────────────────────────────────────────────────
-- One row per analysed creator. JSONB mirrors the shared InfluencerRecord type.
CREATE TABLE IF NOT EXISTS creators (
  id          TEXT PRIMARY KEY,               -- influencer id (or demo slug)
  username    TEXT NOT NULL UNIQUE,
  instagram   JSONB NOT NULL,
  reach       JSONB NOT NULL,
  brand       JSONB NOT NULL,
  meta        JSONB NOT NULL,
  wallet_address TEXT,                        -- optional: creator's payout/accept wallet
  is_demo     BOOLEAN NOT NULL DEFAULT false, -- seeded sample data, not a real analysed account
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Contract facilitator ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS deals (
  id                    TEXT PRIMARY KEY,
  chain_id              INTEGER NOT NULL,
  investor_address      TEXT NOT NULL,
  investee_address      TEXT NOT NULL,
  principal_usdc        NUMERIC(18,6) NOT NULL CHECK (principal_usdc > 0),
  return_amount_usdc    NUMERIC(18,6) NOT NULL CHECK (return_amount_usdc > 0),
  lock_days             INTEGER NOT NULL CHECK (lock_days > 0),
  acceptance_days       INTEGER NOT NULL CHECK (acceptance_days > 0),
  investor_email        TEXT NOT NULL,
  influencer_email      TEXT NOT NULL,
  influencer_username   TEXT NOT NULL,
  investor_name         TEXT NOT NULL,
  contract_address      TEXT NOT NULL,
  deploy_tx_hash        TEXT NOT NULL,
  acceptance_deadline   TIMESTAMPTZ NOT NULL,
  repayment_deadline    TIMESTAMPTZ NOT NULL,
  platform_status       TEXT NOT NULL CHECK (platform_status IN
                          ('deployed','funded','active','complete','refunded')),
  deployed_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  funded_at             TIMESTAMPTZ,
  activated_at          TIMESTAMPTZ,
  completed_at          TIMESTAMPTZ,
  repaid_usdc           NUMERIC(18,6) NOT NULL DEFAULT 0,
  overdue_notified_at   TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Backs the poller: "every deal that could still change on-chain".
CREATE INDEX IF NOT EXISTS idx_deals_open ON deals (platform_status)
  WHERE platform_status IN ('deployed','funded','active');
CREATE INDEX IF NOT EXISTS idx_deals_investor ON deals (lower(investor_address));
CREATE INDEX IF NOT EXISTS idx_deals_investee ON deals (lower(investee_address));

-- Durable audit log of every notification attempt (so a failed email is visible).
CREATE TABLE IF NOT EXISTS notification_log (
  id          BIGSERIAL PRIMARY KEY,
  deal_id     TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  recipient   TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('sent','failed')),
  error       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notification_log_deal ON notification_log (deal_id);

-- Small key/value store (e.g. the dev-chain MockUSDC address).
CREATE TABLE IF NOT EXISTS app_config (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);
