-- ============================================================================
-- Migration: migrations/identity/0004_student_password.sql
-- Database:  DB_IDENTITY (sms-d1-identity)
-- Purpose:   Support PBKDF2-SHA-256 password authentication and brute-force
--            lockout tracking for student roll-number login.
-- ============================================================================

PRAGMA foreign_keys = ON;

ALTER TABLE users
  ADD COLUMN password_hash TEXT;

ALTER TABLE users
  ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0);

ALTER TABLE users
  ADD COLUMN locked_until TEXT;
