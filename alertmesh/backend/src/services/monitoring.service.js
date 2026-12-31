
const { withTransaction } = require("../db/transaction");
const { performHealthCheck } = require("./health-check.service");
const { saveMonitorCheck } = require("./monitor-check.service");
const { completeMonitorClaim, lockMonitor } = require("./monitor-claim.service");
const { updateMonitorStatus } = require("./monitor-status.service");
const { processNotifications } = require("./notification.service");

// The settings that define the request. If one changed during the check, the
// result says nothing about the monitor as it is now.
const REQUEST_SETTINGS = ["url", "method", "expected_status_code", "timeout_ms"];

const discard = (reason) => ({ discarded: reason, notificationIds: [] });

// Saves everything that follows from one check, or nothing at all.
// claimed: the monitor row as claimDueMonitors returned it.
async function saveCheckResult(claimed, checkResult) {
    const outcome = await withTransaction(async (client) => {
        // The lock keeps other workers, edits and deletion out until the end.
        const monitor = await lockMonitor(client, claimed.id);

        if (!monitor) return discard("monitor deleted");

        if (monitor.claim_token !== claimed.claim_token || !monitor.lease_valid) {
            return discard("claim lost");
        }

        const outdated = REQUEST_SETTINGS.some(
            (setting) => monitor[setting] !== claimed[setting]
        );

        if (!monitor.enabled || outdated) {
            // Still due, so the current settings are checked without delay.
            await completeMonitorClaim(client, claimed, { checked: false });
            return discard(outdated ? "monitor edited" : "monitor disabled");
        }

        const check = await saveMonitorCheck(client, claimed.id, checkResult);
        const updated = await updateMonitorStatus(client, monitor, checkResult.success);
        await completeMonitorClaim(client, claimed, { checked: true });

        return { check, ...updated };
    });

    // Reached only after a confirmed commit, and outside the transaction:
    // email errors must not affect monitor status or incident creation.
    if (outcome.notificationIds.length > 0) {
        processNotifications(outcome.notificationIds).catch((error) => {
            console.error("Notification processing error:", error);
        });
    }

    return outcome;
}

// If saving fails, the claim is kept: the lease then delays the next attempt.
async function executeMonitorCheck(monitor) {
    const checkResult = await performHealthCheck(
        monitor.url,
        monitor.expected_status_code,
        monitor.timeout_ms,
        monitor.method
    );

    return saveCheckResult(monitor, checkResult);
}

module.exports = { executeMonitorCheck, saveCheckResult };
