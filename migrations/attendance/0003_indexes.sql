PRAGMA foreign_keys = ON;

CREATE INDEX IF NOT EXISTS idx_period_registers_date_session
  ON period_attendance_registers(academic_session_id, attendance_date);

CREATE INDEX IF NOT EXISTS idx_attendance_corrections_register_desc
  ON attendance_corrections(register_type, register_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_corrections_created_desc
  ON attendance_corrections(created_at DESC);
