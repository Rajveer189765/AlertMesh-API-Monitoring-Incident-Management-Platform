
const { performHealthCheck } = require("./health-check.service");
const { saveMonitorCheck } = require("./monitor-check.service");
const { completeMonitorClaim } = require("./monitor-claim.service");
const { updateMonitorStatus } = require("./monitor-status.service");

async function executeMonitorCheck(monitor) {
    const {
        id,
        url,
        expected_status_code,
        timeout_ms,
        method
    } = monitor;

    const checkResult = await performHealthCheck(
        url,
        expected_status_code,
        timeout_ms,
        method
    );

    const savedCheck = await saveMonitorCheck(id, checkResult);

    const updatedMonitor = await updateMonitorStatus(
        id,
        checkResult.success
    );

    const claimReleased = await completeMonitorClaim(
        id,
        monitor.claim_token
    );

    if (!claimReleased) {
        console.warn(`Monitor ${id}: claim ownership lost.`);
    }

    return {
        check: savedCheck,
        monitor: updatedMonitor
    };
}

module.exports = { executeMonitorCheck };
