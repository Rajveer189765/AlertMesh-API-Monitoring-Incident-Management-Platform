-- Marks the accounts that may sign in with a password of more than 72 bytes.
--
-- bcrypt ignores everything after byte 72. Registration now rejects longer
-- passwords, but accounts created before may have one, and their hash does not
-- show it. They keep working as before. New accounts get FALSE.
--
-- Apply this before starting the new API version, which reads the column.
-- To undo: ALTER TABLE users DROP COLUMN allows_long_password;

ALTER TABLE users
ADD COLUMN allows_long_password BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE users
ALTER COLUMN allows_long_password SET DEFAULT FALSE;
