const assert = require("node:assert/strict");
const http = require("node:http");
const { after, before, beforeEach, describe, test } = require("node:test");

const { createMonitor, createUser, startTestApp } = require("./helpers/app");

describe("monitoring and incidents", () => {
    let app;
    let owner;
    let monitor;

    // Loaded in before(): these modules open the database pool.
    let updateMonitorStatus;
    let claims;
    let performHealthCheck;
    let validateMonitorUrl;

    before(async () => {
        app = await startTestApp();
        owner = await createUser(app.pool, "owner");

        ({ updateMonitorStatus } = require("../src/services/monitor-status.service"));
        claims = require("../src/services/monitor-claim.service");
        ({ performHealthCheck } = require("../src/services/health-check.service"));
        ({ validateMonitorUrl } = require("../src/utils/url-validator"));
    });

    after(async () => {
        await waitForEmails();
        await app.stop();
    });

    beforeEach(async () => {
        await waitForEmails();
        await app.pool.query("DELETE FROM monitors");
        monitor = await createMonitor(app.pool, owner.id);
    });

    // Emails are processed in the background after the status update returns.
    async function waitForEmails() {
        const deadline = Date.now() + 5000;

        while (Date.now() < deadline) {
            const result = await app.pool.query(
                "SELECT 1 FROM notifications WHERE channel = 'EMAIL' AND status = 'PENDING'"
            );

            if (result.rowCount === 0) return;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }

        throw new Error("Email notifications were not processed in time");
    }

    const check = async (...results) => {
        let updated;
        for (const success of results) {
            updated = await updateMonitorStatus(monitor.id, success);
        }
        return updated;
    };

    const getIncidents = async () => (await app.pool.query(
        "SELECT * FROM incidents WHERE monitor_id = $1 ORDER BY created_at",
        [monitor.id]
    )).rows;

    const getEvents = async (incidentId) => (await app.pool.query(
        "SELECT event_type FROM incident_events WHERE incident_id = $1 ORDER BY created_at",
        [incidentId]
    )).rows.map((row) => row.event_type);

    const incidentAction = (incidentId, action) => app.request(
        "PATCH", `/incidents/${incidentId}/${action}`, { token: owner.token }
    );

    test("opens one incident at the failure threshold, not before", async () => {
        assert.equal((await check(false, false)).current_status, "HEALTHY");
        assert.equal((await getIncidents()).length, 0);

        assert.equal((await check(false)).current_status, "DOWN");
        await check(false, false);

        const incidents = await getIncidents();
        assert.equal(incidents.length, 1);
        assert.equal(incidents[0].status, "OPEN");
    });

    test("a success resets the failure count", async () => {
        await check(false, false, true, false, false);
        assert.equal((await getIncidents()).length, 0);
    });

    test("notifies by email and in the app", async () => {
        await check(false, false, false);
        await waitForEmails();

        const [incident] = await getIncidents();
        const { rows } = await app.pool.query(
            `SELECT channel, status FROM notifications
             WHERE incident_id = $1 ORDER BY channel`,
            [incident.id]
        );

        // FAILED is expected here: tests run without SMTP settings.
        assert.deepEqual(rows, [
            { channel: "EMAIL", status: "FAILED" },
            { channel: "IN_APP", status: "SENT" }
        ]);
    });

    test("recovery resolves the incident, a later outage opens a new one", async () => {
        await check(false, false, false, true);
        assert.equal((await getIncidents())[0].status, "OPEN");

        await check(true);
        const [incident] = await getIncidents();
        assert.equal(incident.status, "RESOLVED");
        assert.deepEqual(await getEvents(incident.id), ["CREATED", "RESOLVED"]);

        await check(false, false, false);
        assert.deepEqual(
            (await getIncidents()).map((item) => item.status),
            ["RESOLVED", "OPEN"]
        );
    });

    test("an acknowledged incident still resolves automatically", async () => {
        await check(false, false, false);
        const [incident] = await getIncidents();

        assert.equal((await incidentAction(incident.id, "acknowledge")).status, 200);
        assert.equal((await incidentAction(incident.id, "acknowledge")).status, 409);

        await check(true, true);
        assert.deepEqual(
            await getEvents(incident.id),
            ["CREATED", "ACKNOWLEDGED", "RESOLVED"]
        );
    });

    test("manual resolve during an outage does not silence later alerts", {
        todo: "Phase 1: the incident should reopen after another full threshold"
    }, async () => {
        await check(false, false, false);
        const [incident] = await getIncidents();
        assert.equal((await incidentAction(incident.id, "resolve")).status, 200);

        await check(false, false, false);
        assert.equal((await getIncidents()).at(-1).status, "OPEN");
    });

    test("two workers never claim the same monitor", async () => {
        for (let index = 0; index < 9; index += 1) {
            await createMonitor(app.pool, owner.id);
        }

        const batches = await Promise.all([
            claims.claimDueMonitors(5),
            claims.claimDueMonitors(5)
        ]);
        const ids = batches.flat().map((item) => item.id);

        assert.ok(ids.length > 0);
        assert.equal(new Set(ids).size, ids.length);
    });

    test("only the claim owner can release a monitor", async () => {
        const [claimed] = await claims.claimDueMonitors(1);

        assert.equal(
            await claims.completeMonitorClaim(claimed.id, "00000000-0000-4000-8000-000000000000"),
            false
        );
        assert.equal(
            await claims.completeMonitorClaim(claimed.id, claimed.claim_token),
            true
        );
        assert.deepEqual(await claims.claimDueMonitors(1), []);
    });

    test("health check reports status codes and timeouts", async (context) => {
        const server = http.createServer((request, response) => {
            if (request.url === "/slow") return;
            response.statusCode = request.url === "/ok" ? 200 : 503;
            response.end();
        });

        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

        // The existing development switch that allows localhost targets.
        process.env.NODE_ENV = "development";
        process.env.ALLOW_LOCAL_MONITORING = "true";

        context.after(() => {
            process.env.NODE_ENV = "test";
            delete process.env.ALLOW_LOCAL_MONITORING;
            server.closeAllConnections();
            server.close();
        });

        const base = `http://127.0.0.1:${server.address().port}`;

        assert.equal((await performHealthCheck(`${base}/ok`)).success, true);

        const failing = await performHealthCheck(`${base}/broken`);
        assert.equal(failing.success, false);
        assert.equal(failing.statusCode, 503);

        const slow = await performHealthCheck(`${base}/slow`, 200, 200);
        assert.equal(slow.errorType, "TIMEOUT");
    });

    // IP literals only: the validator classifies them without any network access.
    test("blocks loopback, private and link-local addresses", async () => {
        for (const host of [
            "localhost", "127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1",
            "169.254.169.254", "[::1]", "[fe80::1]", "[fd00::1]"
        ]) {
            const result = await validateMonitorUrl(`http://${host}/`);
            assert.equal(result.valid, false, host);
        }

        assert.equal((await validateMonitorUrl("ftp://8.8.8.8/")).valid, false);
        assert.equal((await validateMonitorUrl("http://8.8.8.8/")).valid, true);
    });

    test("blocks embedded IPv4 and special-use addresses", {
        todo: "Phase 1: confirmed SSRF bypasses"
    }, async () => {
        const accepted = [];

        for (const host of [
            "0.0.0.0", "100.64.0.1", "224.0.0.1", "240.0.0.1", "[::]",
            "[::ffff:127.0.0.1]", "[::ffff:169.254.169.254]", "[64:ff9b::7f00:1]"
        ]) {
            const result = await validateMonitorUrl(`http://${host}/`);
            if (result.valid) accepted.push(host);
        }

        assert.deepEqual(accepted, []);
    });
});
