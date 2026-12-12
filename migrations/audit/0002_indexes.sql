-- ============================================================================
-- Migration: migrations/audit/0002_indexes.sql
-- Database:  DB_AUDIT (sms-d1-audit)
-- Purpose:   Add composite and filter indexes for central audit log pagination.
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_action_entity
  ON audit_logs(created_at DESC, action, entity_type);

CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created
  ON audit_logs(action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity_type_created
  ON audit_logs(entity_type, created_at DESC);
