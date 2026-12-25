-- ============================================================================
-- Migration: migrations/students/0005_admission_query_otp.sql
-- Database:  DB_STUDENTS (sms-d1-students)
-- Purpose:   WhatsApp OTP challenges for public admission enquiry verification
--            (admission_query_otp_challenges).
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS admission_query_otp_challenges (
  id TEXT PRIMARY KEY,
  phone_hash TEXT NOT NULL CHECK (length(phone_hash) = 64),
  otp_hash TEXT NOT NULL CHECK (length(otp_hash) = 64),
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 10),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  delivery_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (delivery_status IN ('PENDING', 'DELIVERED', 'FAILED', 'UNKNOWN')),
  provider_job_id TEXT,
  request_ip_hash TEXT CHECK (request_ip_hash IS NULL OR length(request_ip_hash) = 64),
  consumed_at TEXT,
  invalidated_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_adm_otp_phone_created
  ON admission_query_otp_challenges(phone_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_adm_otp_expires
  ON admission_query_otp_challenges(expires_at);
