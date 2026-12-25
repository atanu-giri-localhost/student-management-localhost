-- Additive column tracking whether a student must replace a temporary or
-- admin-reset password before accessing protected Student portal routes.
PRAGMA foreign_keys = ON;

ALTER TABLE users
  ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0
  CHECK (must_change_password IN (0, 1));
