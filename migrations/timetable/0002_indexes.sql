-- ============================================================================
-- Migration: migrations/timetable/0002_indexes.sql
-- Database:  DB_TIMETABLE (sms-d1-timetable)
-- Purpose:   Hot-path composite indexes for timetable_slots daily/session
--            queries and room-scoped lookups.
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE INDEX IF NOT EXISTS idx_timetable_slots_session_day_period
  ON timetable_slots(academic_session_id, day_of_week, period_number);

CREATE INDEX IF NOT EXISTS idx_timetable_slots_room
  ON timetable_slots(room_id)
  WHERE room_id IS NOT NULL;
