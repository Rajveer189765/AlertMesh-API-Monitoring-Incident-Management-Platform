const { withTransaction } = require("../db/transaction");

async function claimDueMonitors(batchSize = 10) {
    return withTransaction(async (client) => {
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

        return updatedResult.rows;
    });
}

// Locks the monitor until the transaction ends and returns its current row, or
// undefined if it was deleted. Two queries, because the lease must be compared
// with the time after waiting for the lock.
async function lockMonitor(client, monitorId) {
    await client.query("SELECT 1 FROM monitors WHERE id = $1 FOR UPDATE", [monitorId]);

    const result = await client.query(
        `SELECT *, COALESCE(claim_expires_at > clock_timestamp(), FALSE) AS lease_valid
         FROM monitors
         WHERE id = $1`,
        [monitorId]
    );

    return result.rows[0];
}

// Releases only the given claim, never one that another worker holds.
// checked: false leaves the monitor due, because no result was saved.
async function completeMonitorClaim(client, { id, claim_token: claimToken }, { checked }) {
    const result = await client.query(
        `UPDATE monitors
         SET
            last_checked_at = CASE WHEN $3 THEN NOW() ELSE last_checked_at END,
            claim_expires_at = NULL,
            claim_token = NULL
         WHERE id = $1
         AND claim_token = $2`,
        [id, claimToken, checked]
    );

    return result.rowCount === 1;
}

module.exports = {
    claimDueMonitors,
    completeMonitorClaim,
    lockMonitor
};
