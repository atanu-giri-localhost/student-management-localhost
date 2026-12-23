-- ============================================================================
-- Migration: migrations/performance/0003_class_exams_and_school_results.sql
-- Database:  DB_PERFORMANCE (sms-d1-performance)
-- Purpose:   Add class scoping and creator tracking to examinations, and add
--            external school_results / school_result_subjects tables for
--            Class Teacher and Admin reporting.
-- ============================================================================

PRAGMA foreign_keys = ON;

ALTER TABLE examinations ADD COLUMN class_id TEXT;
ALTER TABLE examinations ADD COLUMN created_by_user_id TEXT;

CREATE INDEX IF NOT EXISTS idx_examinations_session_class_pub
  ON examinations (academic_session_id, class_id, is_published);

CREATE TABLE IF NOT EXISTS school_results (
  id TEXT PRIMARY KEY,
  academic_session_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  enrollment_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  school_name TEXT CHECK (school_name IS NULL OR length(trim(school_name)) <= 160),
  exam_name TEXT NOT NULL CHECK (length(trim(exam_name)) BETWEEN 2 AND 120),
  term_type TEXT NOT NULL CHECK (term_type IN ('UNIT_TEST', 'HALF_YEARLY', 'FINAL', 'PRE_BOARD', 'BOARD', 'OTHER')),
  exam_date TEXT CHECK (exam_date IS NULL OR length(exam_date) = 10),
  total_obtained REAL NOT NULL CHECK (total_obtained >= 0),
  total_max REAL NOT NULL CHECK (total_max > 0),
  percentage REAL NOT NULL CHECK (percentage >= 0 AND percentage <= 100),
  grade_label TEXT CHECK (grade_label IS NULL OR length(trim(grade_label)) <= 20),
  remarks TEXT CHECK (remarks IS NULL OR length(remarks) <= 500),
  recorded_by_user_id TEXT NOT NULL,
  updated_by_user_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (enrollment_id, term_type, exam_name COLLATE NOCASE)
);

CREATE INDEX IF NOT EXISTS idx_school_results_session_class
  ON school_results (academic_session_id, class_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_school_results_student_session
  ON school_results (student_id, academic_session_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_school_results_enrollment
  ON school_results (enrollment_id);

CREATE TABLE IF NOT EXISTS school_result_subjects (
  id TEXT PRIMARY KEY,
  school_result_id TEXT NOT NULL REFERENCES school_results(id) ON DELETE RESTRICT,
  subject_name TEXT NOT NULL CHECK (length(trim(subject_name)) BETWEEN 1 AND 80),
  marks_obtained REAL CHECK (marks_obtained IS NULL OR marks_obtained >= 0),
  max_marks REAL NOT NULL CHECK (max_marks > 0),
  is_absent INTEGER NOT NULL DEFAULT 0 CHECK (is_absent IN (0, 1)),
  remarks TEXT CHECK (remarks IS NULL OR length(remarks) <= 200),
  CHECK ((is_absent = 1 AND marks_obtained IS NULL) OR (is_absent = 0 AND marks_obtained IS NOT NULL AND marks_obtained <= max_marks)),
  UNIQUE (school_result_id, subject_name COLLATE NOCASE)
);

CREATE INDEX IF NOT EXISTS idx_school_result_subjects_result
  ON school_result_subjects (school_result_id);
