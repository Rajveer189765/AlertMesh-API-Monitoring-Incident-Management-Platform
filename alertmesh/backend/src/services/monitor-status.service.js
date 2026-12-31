
const pool = require("../config/db");
const {
    createIncident,
    resolveIncident
} = require("./incident.service");

const {
    processNotifications
} = require("./notification.service");

async function updateMonitorStatus(monitorId, checkSuccess) {
    const client = await pool.connect();

    let notificationIds = [];

    try {
        await client.query("BEGIN");

        const monitorResult = await client.query(
            `SELECT *
             FROM monitors
             WHERE id = $1
             FOR UPDATE`,
            [monitorId]
        );

        if (monitorResult.rows.length === 0) {
            throw new Error("Monitor not found");
        }

        const monitor = monitorResult.rows[0];

        let consecutiveFailures = monitor.consecutive_failures;
        let consecutiveSuccesses = monitor.consecutive_successes;
        let currentStatus = monitor.current_status;

        if (checkSuccess) {
            consecutiveSuccesses += 1;
            consecutiveFailures = 0;

            if (consecutiveSuccesses >= monitor.recovery_threshold) {
                currentStatus = "HEALTHY";
            }
        } else {
            consecutiveFailures += 1;
            consecutiveSuccesses = 0;

            if (consecutiveFailures >= monitor.failure_threshold) {
                currentStatus = "DOWN";
            }
        }

        const updateResult = await client.query(
            `UPDATE monitors
             SET consecutive_failures = $1,
                 consecutive_successes = $2,
                 current_status = $3,
                 updated_at = NOW()
             WHERE id = $4
             RETURNING *`,
            [
                consecutiveFailures,
                consecutiveSuccesses,
                currentStatus,
                monitorId
            ]
        );

        const updatedMonitor = updateResult.rows[0];

        if (
            monitor.current_status !== "DOWN" &&
            currentStatus === "DOWN"
        ) {
            // const result = await createIncident(client, monitor);
            // notificationIds.push(...result.notificationIds);
            console.log("[DEBUG] Monitor transitioned to DOWN:", monitor.id);

            const result = await createIncident(client, monitor);
            console.log("[NOTIFICATION DEBUG] createIncident result:", result);

            console.log("[DEBUG] Incident creation result:", result);

            notificationIds.push(...result.notificationIds);

            console.log("[DEBUG] Notification IDs:", notificationIds);
        }

        if (
            monitor.current_status === "DOWN" &&
            currentStatus === "HEALTHY"
        ) {
            const result = await resolveIncident(
                client,
                monitorId,
                monitor.name
            );

            notificationIds.push(...result.notificationIds);
        }
        console.log("[DEBUG] Committing transaction");
        await client.query("COMMIT");

        return updatedMonitor;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
        console.log("[DEBUG] Notifications to process:", notificationIds);
        // Intentionally process notifications outside the DB transaction.
        // Email errors must not affect monitor status or incident creation.
        if (notificationIds.length > 0) {
            processNotifications(notificationIds).catch((error) => {
                console.error("Notification processing error:", error);
            });
        }
    }
}

module.exports = { updateMonitorStatus };
