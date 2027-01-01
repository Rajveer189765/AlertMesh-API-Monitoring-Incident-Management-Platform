-- Records which session replaced a refreshed one. If a logout arrives with a
-- token that a simultaneous refresh has just replaced, the new session can then
-- be revoked as well.
--
-- Apply this before starting the new API version, which writes the column.
-- To undo: ALTER TABLE auth_sessions DROP COLUMN replaced_by;

ALTER TABLE auth_sessions
ADD COLUMN replaced_by UUID REFERENCES auth_sessions(id) ON DELETE SET NULL;
