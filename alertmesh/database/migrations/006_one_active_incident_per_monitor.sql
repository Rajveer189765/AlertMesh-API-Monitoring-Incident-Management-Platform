-- Allows only one active (not resolved) incident per monitor.
--
-- Existing incidents are never changed. If a monitor has several active ones,
-- this migration stops and lists them, so that a person can decide which to
-- resolve. Afterwards it can simply be run again.
--
-- To undo: DROP INDEX idx_incidents_one_active_per_monitor;

-- No incident may be added between the check and the new index. Reading stays
-- possible.
LOCK TABLE incidents IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
    monitor_count INTEGER;
    report TEXT;
BEGIN
    SELECT COUNT(*), string_agg(line, E'\n' ORDER BY line)
    INTO monitor_count, report
    FROM (
        SELECT format(
            '  monitor %s: %s',
            monitor_id,
            string_agg(
                format('incident %s (%s)', id, status),
                ', ' ORDER BY created_at, id
            )
        ) AS line
        FROM incidents
        WHERE status <> 'RESOLVED'
        GROUP BY monitor_id
        HAVING COUNT(*) > 1
    ) AS duplicates;

    IF monitor_count > 0 THEN
        RAISE EXCEPTION USING MESSAGE = format(
            E'%s monitor(s) have more than one active incident:\n%s\n'
            'No incident was changed. Resolve all but one per monitor, '
            'then run the migration again.',
            monitor_count,
            report
        );
    END IF;
END
$$;

CREATE UNIQUE INDEX idx_incidents_one_active_per_monitor
ON incidents(monitor_id)
WHERE status <> 'RESOLVED';
