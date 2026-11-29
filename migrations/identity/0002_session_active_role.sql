-- ============================================================================
-- Migration: migrations/identity/0002_session_active_role.sql
-- Database:  DB_IDENTITY (sms-d1-identity)
-- Purpose:   Persist selected portal active_role on authenticated sessions
--            for explicit multi-role portal isolation.
-- ============================================================================

PRAGMA foreign_keys = ON;

ALTER TABLE sessions
  ADD COLUMN active_role TEXT CHECK (
    active_role IS NULL OR active_role IN ('SUPER_ADMIN', 'COACHING_ADMIN', 'TEACHER', 'STUDENT', 'PARENT')
  );
