-- ============================================================================
-- Migration: migrations/identity/0008_notices.sql
-- Database:  DB_IDENTITY (sms-d1-identity)
-- Purpose:   Add institute notices board table for role-targeted announcements.
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS notices (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 2 AND 160),
  body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 2 AND 4000),
  category TEXT NOT NULL DEFAULT 'GENERAL' CHECK (category IN ('GENERAL', 'EXAM', 'HOLIDAY', 'EVENT', 'URGENT', 'FEE')),
  audience TEXT NOT NULL DEFAULT 'ALL' CHECK (audience IN ('ALL', 'STUDENTS', 'PARENTS', 'TEACHERS', 'ADMINS')),
  is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  published_at TEXT,
  expires_at TEXT CHECK (expires_at IS NULL OR length(expires_at) = 10),
  created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notices_status_audience_pin
  ON notices (status, audience, is_pinned DESC, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_notices_created
  ON notices (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notices_expires
  ON notices (expires_at);
