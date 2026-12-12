-- ============================================================================
-- Migration: migrations/identity/0006_security_and_indexes.sql
-- Database:  DB_IDENTITY (sms-d1-identity)
-- Purpose:   Add stateless D1 sliding-window rate-limit table for auth checks
--            and indexes for cron retention purges, user listing, and outbox scans.
--            Keeps audit_outbox at standard 14 columns across all outbox domains.
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (length(trim(scope)) > 0),
  ip_address TEXT NOT NULL CHECK (length(trim(ip_address)) > 0),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_scope_ip_created
  ON auth_rate_limits(scope, ip_address, created_at);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_created
  ON auth_rate_limits(created_at);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_expires
  ON otp_challenges(expires_at);

CREATE INDEX IF NOT EXISTS idx_sessions_expires
  ON sessions(expires_at);

CREATE INDEX IF NOT EXISTS idx_sessions_revoked
  ON sessions(revoked_at);

CREATE INDEX IF NOT EXISTS idx_users_created_desc
  ON users(created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_audit_outbox_status_created
  ON audit_outbox(status, created_at, id);

CREATE INDEX IF NOT EXISTS idx_audit_outbox_delivered
  ON audit_outbox(status, delivered_at)
  WHERE status = 'DELIVERED';
