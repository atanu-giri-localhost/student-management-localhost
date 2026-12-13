PRAGMA foreign_keys = ON;

-- Speed up class curriculum verification (`class_subjects` lookup by class + academic session)
CREATE INDEX IF NOT EXISTS idx_class_subjects_class_session
  ON class_subjects(class_id, academic_session_id);
