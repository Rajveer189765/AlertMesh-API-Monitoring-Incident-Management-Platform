const assert = require("node:assert/strict");
const http = require("node:http");
const net = require("node:net");
const { after, before, describe, test } = require("node:test");

const { createMonitor, createUser, startTestApp } = require("./helpers/app");

// HTTP allows any three digits, and some servers send codes such as 999. The
// database accepts only 100 to 599.
describe("status codes outside 100 to 599", () => {
    let app;
    let owner;
    let server;
    let url;
    let status;
    let claimDueMonitors;
    let executeMonitorCheck;
    let performHealthCheck;

    before(async () => {
        app = await startTestApp();
        owner = await createUser(app.pool, "owner");

        ({ claimDueMonitors } = require("../src/services/monitor-claim.service"));
        ({ executeMonitorCheck } = require("../src/services/monitoring.service"));
        ({ performHealthCheck } = require("../src/services/health-check.service"));

        // The development switch that allows a local target.
        process.env.NODE_ENV = "development";
        process.env.ALLOW_LOCAL_MONITORING = "true";

        server = http.createServer((_request, response) => {
            response.statusCode = status;
            response.end();
        });
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        url = `http://127.0.0.1:${server.address().port}/`;
    });

    after(async () => {
        server.closeAllConnections();
        server.close();
        await app.stop();
        delete process.env.ALLOW_LOCAL_MONITORING;
    });

    test("600 and 999 are failed checks without a status code", async () => {
        for (status of [600, 999]) {
            const { responseTimeMs, ...result } = await performHealthCheck(url);

            assert.deepEqual(result, {
                success: false,
                statusCode: null,
                errorType: "INVALID_STATUS",
                errorMessage: `The server answered with the invalid status code ${status}`
            });
            assert.ok(responseTimeMs >= 0);
        }
    });

    test("599 is still an ordinary status code", async () => {
        status = 599;
        const result = await performHealthCheck(url, 599);

        assert.equal(result.success, true);
        assert.equal(result.statusCode, 599);
        assert.equal(result.errorType, null);
    });

    test("a code below 100 is a failed check", async () => {
        const raw = net.createServer((socket) => {
            socket.on("error", () => {});
            socket.once("data", () => socket.end("HTTP/1.1 099 Odd\r\nContent-Length: 0\r\n\r\n"));
        });
        await new Promise((resolve) => raw.listen(0, "127.0.0.1", resolve));

        try {
            const result = await performHealthCheck(
                `http://127.0.0.1:${raw.address().port}/`, 200, 1000
            );
            assert.equal(result.success, false);
            assert.equal(result.statusCode, null);
            assert.ok(result.errorType);
        } finally {
            raw.close();
        }
    });

    test("an outage is recorded, reported once and resolved", async () => {
        const { pool } = app;
        const monitor = await createMonitor(pool, owner.id, { url });

        const check = async () => {
            await pool.query("UPDATE monitors SET last_checked_at = NULL WHERE id = $1", [monitor.id]);
            const [claimed] = await claimDueMonitors(1);
            assert.equal(claimed.id, monitor.id);
            await executeMonitorCheck(claimed);

            const { rows } = await pool.query("SELECT * FROM monitors WHERE id = $1", [monitor.id]);
            assert.equal(rows[0].claim_token, null, "the claim is released");
            assert.notEqual(rows[0].last_checked_at, null);
            return rows[0];
        };
        const incidents = async () => (await pool.query(
            "SELECT id, status FROM incidents WHERE monitor_id = $1", [monitor.id]
        )).rows;

        status = 999;
        await check();
        const beforeThreshold = await check();
        assert.equal(beforeThreshold.consecutive_failures, 2);
        assert.equal(beforeThreshold.current_status, "HEALTHY");
        assert.deepEqual(await incidents(), []);

        assert.equal((await check()).current_status, "DOWN");
        await check();
        const [incident, ...others] = await incidents();
        assert.equal(incident.status, "OPEN");
        assert.deepEqual(others, []);

        const notifications = await pool.query(
            "SELECT channel FROM notifications WHERE incident_id = $1 ORDER BY channel", [incident.id]
        );
        assert.deepEqual(notifications.rows.map((row) => row.channel), ["EMAIL", "IN_APP"]);

        const checks = await pool.query(
            `SELECT DISTINCT success, status_code, error_type
             FROM monitor_checks WHERE monitor_id = $1`, [monitor.id]
        );
        assert.deepEqual(checks.rows, [
            { success: false, status_code: null, error_type: "INVALID_STATUS" }
        ]);

        status = 200;
        await check();
        assert.equal((await check()).current_status, "HEALTHY");
        assert.equal((await incidents())[0].status, "RESOLVED");
    });
});
