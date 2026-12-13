-- ============================================================================
-- Migration: migrations/performance/0002_audit_outbox_and_indexes.sql
-- Database:  DB_PERFORMANCE (sms-d1-performance)
-- Purpose:   Add domain-local audit_outbox for OD-09/exam/marks auditability,
--            unique upsert index for daily performance remarks, and hot
--            composite indexes for examinations, exam_subjects, and grading scales.
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS audit_outbox (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  action TEXT NOT NULL CHECK (
    action IN ('CREATE', 'UPDATE', 'DELETE', 'CORRECTION', 'ALLOCATION', 'REVERSAL', 'REVOKE', 'UNLINK')
  ),
  entity_type TEXT NOT NULL CHECK (length(trim(entity_type)) > 0),
  entity_id TEXT NOT NULL,
  old_values TEXT,
  new_values TEXT,
  ip_address TEXT,
  request_id TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DELIVERED', 'FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  created_at TEXT NOT NULL,
  delivered_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_outbox_pending
  ON audit_outbox(status, created_at)
  WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_audit_outbox_status_created
  ON audit_outbox(status, created_at);

-- Prevent duplicate same-day performance remarks per teacher, date, category, subject, and enrollment.
-- COALESCE(subject_id, '') ensures NULL subject_id (GENERAL remarks) participates in uniqueness.
CREATE UNIQUE INDEX IF NOT EXISTS idx_performance_records_upsert
  ON performance_records(
    teacher_profile_id,
    evaluation_date,
    category,
    COALESCE(subject_id, ''),
    enrollment_id
  );

-- Hot list and reporting indexes
CREATE INDEX IF NOT EXISTS idx_examinations_published_start
  ON examinations(is_published, start_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_examinations_start_created
  ON examinations(start_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_performance_records_date_created
  ON performance_records(evaluation_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_exam_subjects_subject
  ON exam_subjects(subject_id, exam_date);

CREATE INDEX IF NOT EXISTS idx_grading_scales_active_session
  ON grading_scales(is_active, academic_session_id, effective_from);
