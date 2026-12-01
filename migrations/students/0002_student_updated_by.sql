-- Record the last editor of a student record.
-- `updated_by` is a soft UUID reference to an identity `users.id` (cross-D1, no FK).
ALTER TABLE students ADD COLUMN updated_by TEXT;