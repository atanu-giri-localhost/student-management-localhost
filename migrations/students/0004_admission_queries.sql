-- ============================================================================
-- Migration: migrations/students/0004_admission_queries.sql
-- Database:  DB_STUDENTS (sms-d1-students)
-- Purpose:   Public admission enquiry queue (admission_queries) and sliding-
--            window rate-limit / Turnstile nonce replay ledger
--            (admission_query_rate_limits).
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS admission_queries (
  id TEXT PRIMARY KEY,
  reference_code TEXT NOT NULL UNIQUE CHECK (length(trim(reference_code)) > 0),
  parent_name TEXT NOT NULL CHECK (length(trim(parent_name)) BETWEEN 2 AND 120),
  student_name TEXT NOT NULL CHECK (length(trim(student_name)) BETWEEN 2 AND 120),
  target_class TEXT NOT NULL CHECK (length(trim(target_class)) BETWEEN 1 AND 60),
  program_type TEXT NOT NULL CHECK (program_type IN ('COACHING_AND_MESS', 'COACHING_ONLY')),
  phone_normalized TEXT NOT NULL CHECK (length(phone_normalized) BETWEEN 10 AND 16),
  message TEXT CHECK (message IS NULL OR length(message) <= 1000),
  status TEXT NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'CONTACTED', 'ADMITTED', 'CLOSED')),
  admin_notes TEXT CHECK (admin_notes IS NULL OR length(admin_notes) <= 1000),
  handled_by_user_id TEXT,
  ip_hash TEXT CHECK (ip_hash IS NULL OR length(ip_hash) = 64),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admission_queries_status_created
  ON admission_queries(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admission_queries_created
  ON admission_queries(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admission_queries_phone_created
  ON admission_queries(phone_normalized, created_at DESC);

CREATE TABLE IF NOT EXISTS admission_query_rate_limits (
  id TEXT PRIMARY KEY,
  bucket_type TEXT NOT NULL CHECK (bucket_type IN ('IP', 'PHONE', 'CAPTCHA_NONCE')),
  key_hash TEXT NOT NULL CHECK (length(key_hash) = 64),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_adm_query_rl_bucket_key_created
  ON admission_query_rate_limits(bucket_type, key_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_adm_query_rl_created
  ON admission_query_rate_limits(created_at);
