-- ============================================================================
-- Migration: migrations/attendance/0002_teacher_attendance.sql
-- Database:  DB_ATTENDANCE (sms-d1-attendance)
-- Purpose:   Admin-managed daily attendance for teacher profiles.
--            One row per (teacher_profile_id, attendance_date); cross-D1
--            teacher reference is a soft UUID (teacher_profiles lives in
--            DB_ACADEMICS) and is validated in the service layer.
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS teacher_attendance_records (
  id TEXT PRIMARY KEY,
  teacher_profile_id TEXT NOT NULL,
  attendance_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('PRESENT', 'ABSENT', 'LATE', 'LEAVE')
  ),
  remarks TEXT,
  marked_by_user_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (teacher_profile_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_teacher_attendance_date
  ON teacher_attendance_records (attendance_date DESC);

CREATE INDEX IF NOT EXISTS idx_teacher_attendance_teacher
  ON teacher_attendance_records (teacher_profile_id, attendance_date DESC);