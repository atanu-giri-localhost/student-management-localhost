-- 0007_otp_rate_limits.sql
-- Decouples OTP anti-enumeration throttling (60s cooldown + rolling hourly/daily caps)
-- from otp_challenges using keyed SHA-256 HMAC phone hashes (never plaintext phones).
CREATE TABLE IF NOT EXISTS otp_rate_limits (
  id TEXT PRIMARY KEY,
  phone_hash TEXT NOT NULL CHECK (length(phone_hash) = 64),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_otp_rate_limits_phone_created
  ON otp_rate_limits (phone_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_otp_rate_limits_created
  ON otp_rate_limits (created_at);
