
const {
    createIncident,
    reopenIncident,
    resolveIncident
} = require("./incident.service");

// Part of a larger transaction: the caller must have locked the monitor, and
// sends the returned notifications after the commit.
async function updateMonitorStatus(client, monitor, checkSuccess) {
    const notificationIds = [];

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
            monitor.id
        ]
    );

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
        consecutiveFailures >= monitor.failure_threshold
    ) {
        const result = await reopenIncident(client, monitor);

        notificationIds.push(...result.notificationIds);
    }

    if (
        monitor.current_status === "DOWN" &&
        currentStatus === "HEALTHY"
    ) {
        const result = await resolveIncident(
            client,
            monitor.id,
            monitor.name
        );

        notificationIds.push(...result.notificationIds);
    }

    return { monitor: updateResult.rows[0], notificationIds };
}

module.exports = { updateMonitorStatus };
