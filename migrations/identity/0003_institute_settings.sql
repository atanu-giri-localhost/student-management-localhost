-- ============================================================================
-- Student Management System - Migration 0003 (DB_IDENTITY)
-- Institute settings singleton table and initial configuration seed row.
-- Target D1 database: DB_IDENTITY (sms-d1-identity)
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS institute_settings (
  id TEXT PRIMARY KEY,
  institute_name TEXT NOT NULL,
  tagline TEXT,
  default_due_day_of_month INTEGER NOT NULL DEFAULT 10 CHECK (default_due_day_of_month BETWEEN 1 AND 28),
  support_phone TEXT,
  support_email TEXT,
  address TEXT,
  updated_by_user_id TEXT,
  updated_at TEXT NOT NULL
);

INSERT INTO institute_settings (
  id,
  institute_name,
  tagline,
  default_due_day_of_month,
  support_phone,
  support_email,
  address,
  updated_by_user_id,
  updated_at
) VALUES (
  'default',
  'Apex Coaching Institute',
  'Student Management System',
  10,
  NULL,
  NULL,
  NULL,
  NULL,
  '2026-04-01T00:00:00.000Z'
)
ON CONFLICT(id) DO NOTHING;
