-- ============================================================================
-- Migration: migrations/students/0003_guards_and_indexes.sql
-- Database:  DB_STUDENTS (sms-d1-students)
-- Purpose:   Case-insensitive admission uniqueness, duplicate identity lookup,
--            single-ACTIVE-enrollment & active roll-number uniqueness guards,
--            single primary guardian constraint (OD-05), and hot-path indexes.
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE UNIQUE INDEX IF NOT EXISTS idx_students_admission_number_ci
  ON students(LOWER(TRIM(admission_number)));

CREATE INDEX IF NOT EXISTS idx_students_identity_lookup
  ON students(LOWER(TRIM(full_name)), date_of_birth, emergency_contact_phone);

CREATE INDEX IF NOT EXISTS idx_students_photo_file
  ON students(photo_file_id);

CREATE INDEX IF NOT EXISTS idx_students_created_at_desc
  ON students(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_parent_profiles_created_at_desc
  ON parent_profiles(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_file_objects_created_at_desc
  ON file_objects(created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_enrollments_single_active_student
  ON enrollments(student_id)
  WHERE enrollment_status = 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS idx_enrollments_active_roll
  ON enrollments(academic_session_id, class_id, LOWER(TRIM(roll_number)))
  WHERE roll_number IS NOT NULL AND enrollment_status = 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS idx_parent_students_single_primary
  ON parent_students(student_id)
  WHERE is_primary = 1;
