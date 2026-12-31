const { claimDueMonitors } = require("../services/monitor-claim.service");
const { executeMonitorCheck } = require("../services/monitoring.service");

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function runWorker() {
    console.log("AlertMesh monitoring worker started.");

    while (true) {
        try {
            const monitors = await claimDueMonitors(10);

            if (monitors.length === 0) {
                console.log("No monitors due for checking.");
            } else {
                console.log(`Claimed ${monitors.length} monitors.`);

                const results = await Promise.allSettled(
                    monitors.map(monitor => executeMonitorCheck(monitor))
                );

                results.forEach((result, index) => {
                    if (result.status === "fulfilled") {
                        const { discarded } = result.value;

                        console.log(
                            `Monitor ${monitors[index].id}: ` +
                            (discarded ? `result discarded, ${discarded}` : "check completed")
                        );
                    } else {
                        console.error(
                            `Monitor ${monitors[index].id}:`,
                            result.reason
                        );
                    }
                });
            }
        } catch (error) {
            console.error("Worker iteration failed:", error);
        }

        await sleep(5000);
    }
}

runWorker();