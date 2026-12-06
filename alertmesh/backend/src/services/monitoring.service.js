const { performHealthCheck } = require("./health-check.service");
const { saveMonitorCheck } = require("./monitor-check.service");
const { completeMonitorClaim } = require("./monitor-claim.service");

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

    const claimReleased = await completeMonitorClaim(id, monitor.claim_token);

    if (!claimReleased) {
        console.warn(`Monitor ${id}: claim ownership lost.`);
    }

    return savedCheck;
}

module.exports = { executeMonitorCheck };