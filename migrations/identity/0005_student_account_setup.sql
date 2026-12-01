-- Add hashed, expiring student setup codes. Legacy password hashes cannot tell
-- a DOB-derived password from a staff-set password, so require a fresh setup
-- for existing student password accounts and revoke their student sessions.
PRAGMA foreign_keys = ON;

ALTER TABLE users ADD COLUMN student_setup_hash TEXT;
ALTER TABLE users ADD COLUMN student_setup_expires_at TEXT;

UPDATE sessions
SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE revoked_at IS NULL AND (active_role = 'STUDENT' OR active_role IS NULL)
  AND user_id IN (
    SELECT u.id FROM users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id AND r.name = 'STUDENT'
    WHERE u.password_hash IS NOT NULL
  );

UPDATE users
SET password_hash = NULL, failed_login_attempts = 0, locked_until = NULL
WHERE password_hash IS NOT NULL AND id IN (
  SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND r.name = 'STUDENT'
);
