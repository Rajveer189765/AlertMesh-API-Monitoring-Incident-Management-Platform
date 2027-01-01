const pool = require("../config/db");
const { settlesWithin } = require("./settles-within");

// Releasing claims and closing the pool can add 6 seconds. Together this stays
// below the 30 seconds that Kubernetes waits by default before it kills.
const DEFAULT_TIMEOUT_SECONDS = 20;
const POOL_TIMEOUT_MS = 3000;

function getShutdownTimeoutMs() {
    const value = process.env.SHUTDOWN_TIMEOUT_SECONDS || DEFAULT_TIMEOUT_SECONDS;
    const seconds = Number(value);

    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 600) {
        throw new Error("SHUTDOWN_TIMEOUT_SECONDS must be a whole number from 1 to 600");
    }

    return seconds * 1000;
}

// Calls stop(timeoutMs) on the first SIGTERM or SIGINT, then closes the
// database pool and exits. stop() resolves with true if all work was finished.
function exitOnSignals(name, stop) {
    const timeoutMs = getShutdownTimeoutMs();
    let shuttingDown = false;

    const shutDown = async (signal) => {
        // Later signals change nothing: the deadline already limits the wait,
        // and some tools send the same signal twice.
        if (shuttingDown) {
            console.log(`${signal}: ${name} is already shutting down.`);
            return;
        }

        shuttingDown = true;
        console.log(`${signal}: ${name} is shutting down (at most ${timeoutMs / 1000} s).`);

        let clean = false;

        try {
            clean = await stop(timeoutMs);
        } catch (error) {
            console.error("Shutdown failed:", error);
        }

        // Waits for running transactions. Those that are cut off roll back.
        const closed = await settlesWithin(pool.end(), POOL_TIMEOUT_MS);

        console.log(
            clean && closed
                ? `${name} stopped.`
                : `${name} stopped before all work was finished.`
        );
        process.exit(clean && closed ? 0 : 1);
    };

    process.on("SIGTERM", shutDown);
    process.on("SIGINT", shutDown);
}

module.exports = { exitOnSignals };
