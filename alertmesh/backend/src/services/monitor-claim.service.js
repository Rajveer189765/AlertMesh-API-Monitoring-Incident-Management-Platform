const pool = require("../config/db");

async function claimDueMonitors(batchSize = 10) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const query = `
            SELECT *
            FROM monitors
            WHERE enabled = TRUE
            AND (
                last_checked_at IS NULL
                OR last_checked_at <= NOW() -
                    (interval_seconds * INTERVAL '1 second')
            )
            AND (
                claim_expires_at IS NULL
                OR claim_expires_at <= NOW()
            )
            ORDER BY last_checked_at ASC NULLS FIRST
            LIMIT $1
            FOR UPDATE SKIP LOCKED;
        `;

        const result = await client.query(query, [batchSize]);

        const monitors = result.rows;

        if (monitors.length === 0) {
            await client.query("COMMIT");
            return [];
        }

        const monitorIds = monitors.map(monitor => monitor.id);

        const updateQuery = `
            UPDATE monitors
            SET
                claim_expires_at = NOW() + INTERVAL '2 minutes',
                claim_token = gen_random_uuid()
            WHERE id = ANY($1::uuid[])
            RETURNING *;
        `;

        const updatedResult = await client.query(
            updateQuery,
            [monitorIds]
        );

        await client.query("COMMIT");

        return updatedResult.rows;

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;

    } finally {
        client.release();
    }
}

async function completeMonitorClaim(monitorId, claimToken) {
    const query = `
        UPDATE monitors
        SET
            last_checked_at = NOW(),
            claim_expires_at = NULL,
            claim_token = NULL
        WHERE id = $1
        AND claim_token = $2;
    `;

    const result = await pool.query(query, [monitorId, claimToken]);

    return result.rowCount === 1;
}

module.exports = { claimDueMonitors, completeMonitorClaim };