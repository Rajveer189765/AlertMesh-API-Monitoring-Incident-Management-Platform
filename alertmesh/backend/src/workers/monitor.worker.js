// Before the imports below, because they read the settings.
if (require.main === module) {
    require("../config/env").requireValidEnvironment({ api: false });
}

const pool = require("../config/db");
const {
    claimDueMonitors,
    completeMonitorClaim
} = require("../services/monitor-claim.service");
const { executeMonitorCheck } = require("../services/monitoring.service");
const {
    getRecoveryWindowMinutes,
    processPendingEmails,
    stopEmails
} = require("../services/notification.service");
const { settlesWithin } = require("../utils/settles-within");
const { exitOnSignals } = require("../utils/shutdown");

const BATCH_SIZE = 10;
const PAUSE_MS = 5000;
const EMAIL_RECOVERY_INTERVAL_MS = 60 * 1000;
const RELEASE_TIMEOUT_MS = 3000;

function createWorker() {
    // Claimed monitors whose check has not ended yet.
    const unfinished = new Set();

    let stopping = false;
    let running = Promise.resolve();
    let endPause = () => {};
    let lastEmailRecovery = -Infinity;

    const pause = () => new Promise((resolve) => {
        const timer = setTimeout(resolve, PAUSE_MS);

        endPause = () => {
            clearTimeout(timer);
            resolve();
        };
    });

    // Only releases claims this worker still holds: the token must match. A
    // check that ends later finds its claim gone and saves nothing.
    const releaseUnfinished = () => Promise.allSettled(
        [...unfinished].map((monitor) =>
            completeMonitorClaim(pool, monitor, { checked: false })
        )
    );

    // Emails of an earlier crash. New incidents trigger their own emails.
    const recoverEmails = () => {
        if (performance.now() - lastEmailRecovery < EMAIL_RECOVERY_INTERVAL_MS) return;

        lastEmailRecovery = performance.now();
        processPendingEmails();
    };

    const checkMonitor = async (monitor) => {
        try {
            const { discarded } = await executeMonitorCheck(monitor);

            console.log(
                `Monitor ${monitor.id}: ` +
                (discarded ? `result discarded, ${discarded}` : "check completed")
            );
            return true;
        } catch (error) {
            console.error(`Monitor ${monitor.id}:`, error);
            return false;
        } finally {
            unfinished.delete(monitor);
        }
    };

    // Returns true if more monitors are probably waiting.
    const processBatch = async () => {
        const monitors = await claimDueMonitors(BATCH_SIZE);
        monitors.forEach((monitor) => unfinished.add(monitor));

        if (stopping) {
            await releaseUnfinished();
            return false;
        }

        if (monitors.length === 0) {
            console.log("No monitors due for checking.");
            return false;
        }

        console.log(`Claimed ${monitors.length} monitors.`);
        const completed = await Promise.all(monitors.map(checkMonitor));

        // If nothing could be saved, the database needs the pause.
        return monitors.length === BATCH_SIZE && completed.includes(true);
    };

    const run = async () => {
        while (!stopping) {
            let hasBacklog = false;

            try {
                recoverEmails();
                hasBacklog = await processBatch();
            } catch (error) {
                console.error("Worker iteration failed:", error);
            }

            if (!hasBacklog && !stopping) await pause();
        }
    };

    return {
        start() {
            console.log("AlertMesh monitoring worker started.");
            running = run();
        },

        // Finishes the running checks and the current email, but starts nothing
        // new. Resolves with false if the time was not enough.
        async stop(timeoutMs) {
            stopping = true;
            endPause();

            const work = Promise.all([running, stopEmails()]);

            if (await settlesWithin(work, timeoutMs)) return true;

            await settlesWithin(releaseUnfinished(), RELEASE_TIMEOUT_MS);
            return false;
        }
    };
}

if (require.main === module) {
    // Reports a wrong setting now instead of at the first email.
    getRecoveryWindowMinutes();

    const worker = createWorker();
    exitOnSignals("AlertMesh worker", worker.stop);
    worker.start();
}

module.exports = { createWorker };
