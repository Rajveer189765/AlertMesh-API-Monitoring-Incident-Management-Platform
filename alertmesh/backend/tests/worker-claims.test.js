const assert = require("node:assert/strict");
const http = require("node:http");
const { after, before, beforeEach, describe, test } = require("node:test");

const { createMonitor, createUser, startTestApp } = require("./helpers/app");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe("worker claims", () => {
    let app;
    let pool;
    let owner;
    let server;
    let baseUrl;
    let monitorId;

    // Loaded in before(): these modules open the database pool.
    let claimDueMonitors;
    let executeMonitorCheck;

    // What the monitored server does. duringRequest runs before it answers,
    // which is exactly while the worker is waiting for the result.
    let status;
    let duringRequest;
    let requests;

    before(async () => {
        app = await startTestApp();
        pool = app.pool;
        owner = await createUser(pool, "owner");

        ({ claimDueMonitors } = require("../src/services/monitor-claim.service"));
        ({ executeMonitorCheck } = require("../src/services/monitoring.service"));

        // The development switch that allows a local target.
        process.env.NODE_ENV = "development";
        process.env.ALLOW_LOCAL_MONITORING = "true";

        server = http.createServer(async (request, response) => {
            requests += 1;
            const answer = status;
            const hook = duringRequest;
            duringRequest = null;
            await hook?.();
            response.statusCode = answer;
            response.end();
        });
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
        server.closeAllConnections();
        server.close();
        await waitForEmails();
        await app.stop();
    });

    beforeEach(async () => {
        await waitForEmails();
        await pool.query("DELETE FROM notifications");
        await pool.query("DELETE FROM monitors");

        const monitor = await createMonitor(pool, owner.id, {
            url: `${baseUrl}/health`, failureThreshold: 1, recoveryThreshold: 1
        });
        monitorId = monitor.id;
        status = 503;
        duringRequest = null;
        requests = 0;
    });

    // Emails are processed in the background after a result is saved.
    async function waitForEmails() {
        for (let attempt = 0; attempt < 250; attempt += 1) {
            const result = await pool.query(
                "SELECT 1 FROM notifications WHERE channel = 'EMAIL' AND status = 'PENDING'"
            );
            if (result.rowCount === 0) return;
            await sleep(20);
        }
        throw new Error("Email notifications were not processed in time");
    }

    const claim = async () => (await claimDueMonitors(1))[0];

    const change = (sql) =>
        pool.query(`UPDATE monitors SET ${sql} WHERE id = $1`, [monitorId]);

    const expireLease = () => change("claim_expires_at = NOW() - INTERVAL '1 second'");
    const makeDue = () => change("last_checked_at = NULL");

    const readState = async () => (await pool.query(
        `SELECT m.current_status AS status,
                m.consecutive_failures AS failures,
                m.consecutive_successes AS successes,
                m.claim_token AS token,
                m.last_checked_at IS NOT NULL AS checked,
                (SELECT COUNT(*)::int FROM monitor_checks WHERE monitor_id = m.id) AS checks,
                (SELECT COUNT(*)::int FROM incidents WHERE monitor_id = m.id) AS incidents,
                (SELECT COUNT(*)::int FROM incident_events) AS events,
                (SELECT COUNT(*)::int FROM notifications) AS notifications
         FROM monitors m WHERE m.id = $1`,
        [monitorId]
    )).rows[0];

    const UNTOUCHED = {
        status: "HEALTHY", failures: 0, successes: 0, checked: false,
        checks: 0, incidents: 0, events: 0, notifications: 0
    };
    const ONE_FAILURE = {
        status: "DOWN", failures: 1, successes: 0, checked: true,
        checks: 1, incidents: 1, events: 1, notifications: 2, token: null
    };

    test("a failed check is saved completely and releases the claim", async () => {
        await executeMonitorCheck(await claim());

        assert.deepEqual(await readState(), ONE_FAILURE);
        assert.equal(await claim(), undefined, "It is not due again yet");
    });

    test("a successful check is saved completely and releases the claim", async () => {
        status = 200;
        await executeMonitorCheck(await claim());

        assert.deepEqual(await readState(), {
            ...UNTOUCHED, successes: 1, checked: true, checks: 1, token: null
        });
    });

    test("thresholds count each check once", async () => {
        await change("failure_threshold = 3, recovery_threshold = 2");

        const seen = [];
        for (const next of [503, 503, 200, 503, 503, 503, 503, 200, 200]) {
            status = next;
            await makeDue();
            await executeMonitorCheck(await claim());
            const { status: current, incidents } = await readState();
            seen.push(`${current}/${incidents}`);
        }

        assert.deepEqual(seen, [
            "HEALTHY/0", "HEALTHY/0", "HEALTHY/0", "HEALTHY/0", "HEALTHY/0",
            "DOWN/1", "DOWN/1", "DOWN/1", "HEALTHY/1"
        ]);
        assert.equal((await readState()).checks, 9);
    });

    describe("a worker that lost its claim writes nothing", () => {
        test("the lease expired, even if nobody else claimed the monitor", async () => {
            const claimed = await claim();
            duringRequest = expireLease;

            await executeMonitorCheck(claimed);

            assert.deepEqual(await readState(), { ...UNTOUCHED, token: claimed.claim_token });
            assert.equal((await claim()).id, monitorId, "Another worker can take over");
        });

        test("another worker reclaimed it and is still working", async () => {
            const first = await claim();
            let second;
            duringRequest = async () => {
                await expireLease();
                second = await claim();
            };

            await executeMonitorCheck(first);
            // The claim of the second worker must survive.
            assert.deepEqual(await readState(), { ...UNTOUCHED, token: second.claim_token });

            await executeMonitorCheck(second);
            assert.deepEqual(await readState(), ONE_FAILURE);
        });

        test("another worker already finished the check", async () => {
            const first = await claim();
            duringRequest = async () => {
                await expireLease();
                await executeMonitorCheck(await claim());
            };

            await executeMonitorCheck(first);

            assert.equal(requests, 2);
            assert.deepEqual(await readState(), ONE_FAILURE);
        });

        test("a late failure does not reopen what a newer check found healthy", async () => {
            const first = await claim();
            duringRequest = async () => {
                await expireLease();
                status = 200;
                await executeMonitorCheck(await claim());
            };

            await executeMonitorCheck(first);

            assert.deepEqual(await readState(), {
                ...UNTOUCHED, successes: 1, checked: true, checks: 1, token: null
            });
        });

        test("the lease expires while waiting for a database lock", async () => {
            const claimed = await claim();
            const blocker = await pool.connect();
            let unblocked;

            duringRequest = async () => {
                await change("claim_expires_at = NOW() + INTERVAL '300 milliseconds'");
                await blocker.query("BEGIN");
                await blocker.query("SELECT 1 FROM monitors WHERE id = $1 FOR UPDATE", [monitorId]);
                unblocked = sleep(600).then(() => blocker.query("ROLLBACK"));
            };

            await executeMonitorCheck(claimed);
            await unblocked;
            blocker.release();

            assert.deepEqual(await readState(), { ...UNTOUCHED, token: claimed.claim_token });
        });

        test("the same claim cannot be used twice at the same time", async () => {
            const claimed = await claim();

            await Promise.all([
                executeMonitorCheck(claimed),
                executeMonitorCheck(claimed),
                executeMonitorCheck(claimed)
            ]);

            assert.equal(requests, 3);
            assert.deepEqual(await readState(), ONE_FAILURE);
        });
    });

    describe("the monitor changes during the check", () => {
        const updateThroughApi = async (body) => {
            const response = await app.request("PATCH", `/monitors/${monitorId}`, {
                token: owner.token, body
            });
            assert.equal(response.status, 200);
        };

        test("disabled: the result is dropped and the claim released", async () => {
            duringRequest = () => updateThroughApi({ enabled: false });

            await executeMonitorCheck(await claim());
            assert.deepEqual(await readState(), { ...UNTOUCHED, token: null });

            await updateThroughApi({ enabled: true });
            assert.equal((await claim()).id, monitorId, "It is checked again at once");
        });

        for (const body of [
            { url: "http://127.0.0.1:1/other" },
            { method: "POST" },
            { expectedStatusCode: 503 },
            { timeoutMs: 4000 }
        ]) {
            const [field] = Object.keys(body);

            test(`${field} edited: the outdated result is dropped`, async () => {
                duringRequest = () => updateThroughApi(body);

                await executeMonitorCheck(await claim());
                assert.deepEqual(await readState(), { ...UNTOUCHED, token: null });

                const next = await claim();
                assert.equal(next.id, monitorId, "It is checked again at once");
            });
        }

        test("thresholds edited: the result counts with the new values", async () => {
            await change("failure_threshold = 5");
            duringRequest = () => updateThroughApi({
                name: "Renamed", failureThreshold: 1, intervalSeconds: 300
            });

            await executeMonitorCheck(await claim());

            assert.deepEqual(await readState(), ONE_FAILURE);
            const { rows } = await pool.query("SELECT title FROM incidents");
            assert.deepEqual(rows, [{ title: "Renamed is DOWN" }]);
        });

        test("deleted: nothing is saved and nothing fails", async () => {
            duringRequest = async () => {
                const response = await app.request("DELETE", `/monitors/${monitorId}`, {
                    token: owner.token
                });
                assert.equal(response.status, 200);
            };

            await executeMonitorCheck(await claim());

            for (const table of ["monitor_checks", "incidents", "notifications"]) {
                assert.equal((await pool.query(`SELECT 1 FROM ${table}`)).rowCount, 0, table);
            }
        });
    });

    // A trigger makes one step of the transaction fail.
    describe("nothing is saved if one step fails", () => {
        before(() => pool.query(
            `CREATE FUNCTION fail_step() RETURNS trigger LANGUAGE plpgsql
             AS $$ BEGIN RAISE EXCEPTION 'step failed'; END $$`
        ));

        for (const [step, table, event, condition] of [
            ["saving the check", "monitor_checks", "INSERT", ""],
            ["updating the status", "monitors", "UPDATE OF current_status", ""],
            ["creating the incident", "incidents", "INSERT", ""],
            ["adding the timeline event", "incident_events", "INSERT", ""],
            ["creating notifications", "notifications", "INSERT", ""],
            ["releasing the claim", "monitors", "UPDATE OF claim_token",
                "WHEN (NEW.claim_token IS NULL)"]
        ]) {
            test(step, async (context) => {
                const claimed = await claim();
                await pool.query(
                    `CREATE TRIGGER fail_step BEFORE ${event} ON ${table}
                     FOR EACH ROW ${condition} EXECUTE FUNCTION fail_step()`
                );
                const dropTrigger = () =>
                    pool.query(`DROP TRIGGER IF EXISTS fail_step ON ${table}`);
                context.after(dropTrigger);

                await assert.rejects(executeMonitorCheck(claimed), /step failed/);
                assert.deepEqual(await readState(), {
                    ...UNTOUCHED, token: claimed.claim_token
                });

                // The lease delays the next attempt, which then counts once.
                assert.equal(await claim(), undefined);
                await dropTrigger();
                await expireLease();
                await executeMonitorCheck(await claim());
                assert.deepEqual(await readState(), ONE_FAILURE);
            });
        }
    });
});
