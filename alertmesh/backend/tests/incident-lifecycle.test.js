const assert = require("node:assert/strict");
const { after, before, beforeEach, describe, test } = require("node:test");

const { createMonitor, createUser, saveResult, startTestApp } = require("./helpers/app");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe("incident lifecycle", () => {
    let app;
    let pool;
    let owner;
    let member;
    let stranger;
    let monitor;

    before(async () => {
        app = await startTestApp();
        pool = app.pool;
        owner = await createUser(pool, "owner");
        member = await createUser(pool, "member");
        stranger = await createUser(pool, "stranger");
    });

    after(async () => {
        await waitForEmails();
        await app.stop();
    });

    beforeEach(async () => {
        await waitForEmails();
        await pool.query("DELETE FROM notifications");
        await pool.query("DELETE FROM projects");
        // Three failures to open, two successes to recover.
        monitor = await createMonitor(pool, owner.id);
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

    const fail = async (times) => {
        for (let index = 0; index < times; index += 1) await saveResult(pool, monitor.id, false);
    };
    const succeed = async (times) => {
        for (let index = 0; index < times; index += 1) await saveResult(pool, monitor.id, true);
    };

    const getIncidents = async () => (await pool.query(
        "SELECT * FROM incidents WHERE monitor_id = $1 ORDER BY created_at", [monitor.id]
    )).rows;

    const getEvents = async (incidentId) => (await pool.query(
        "SELECT * FROM incident_events WHERE incident_id = $1 ORDER BY created_at", [incidentId]
    )).rows;

    const eventTypes = async (incidentId) =>
        (await getEvents(incidentId)).map((event) => event.event_type);

    const getNotifications = async () => (await pool.query(
        `SELECT u.name AS recipient, n.channel, n.title, n.incident_id
         FROM notifications n JOIN users u ON u.id = n.user_id
         ORDER BY n.created_at, u.name, n.channel`
    )).rows;

    const act = (incidentId, action, user = owner) => app.request(
        "PATCH", `/incidents/${incidentId}/${action}`, { token: user.token }
    );

    const resolve = async (incidentId) =>
        assert.equal((await act(incidentId, "resolve")).status, 200);

    // Opens an incident and resolves it by hand while the outage continues.
    const openAndResolve = async () => {
        await fail(3);
        const [incident] = await getIncidents();
        await resolve(incident.id);
        return incident;
    };

    test("manual resolve resets the failure counter, the monitor stays down", async () => {
        await fail(5);
        await resolve((await getIncidents())[0].id);

        const { rows } = await pool.query(
            "SELECT consecutive_failures, current_status FROM monitors WHERE id = $1",
            [monitor.id]
        );
        assert.deepEqual(rows, [{ consecutive_failures: 0, current_status: "DOWN" }]);
    });

    test("a continuing outage reopens the same incident at the full threshold", async () => {
        const original = await openAndResolve();
        const eventsBefore = await getEvents(original.id);

        await fail(2);
        assert.equal((await getIncidents())[0].status, "RESOLVED");
        assert.equal((await getEvents(original.id)).length, 2);

        await fail(1);
        const incidents = await getIncidents();
        assert.equal(incidents.length, 1);

        const [reopened] = incidents;
        assert.equal(reopened.id, original.id);
        assert.equal(reopened.status, "OPEN");
        assert.deepEqual(reopened.detected_at, original.detected_at);
        assert.deepEqual(reopened.created_at, original.created_at);
        assert.equal(reopened.resolved_at, null);
        assert.equal(reopened.resolved_by_user_id, null);

        const events = await getEvents(original.id);
        assert.deepEqual(events.slice(0, 2), eventsBefore);
        assert.deepEqual(
            events.map((event) => event.event_type), ["CREATED", "RESOLVED", "REOPENED"]
        );
        assert.equal(events[1].actor_user_id, owner.id);
        assert.equal(events[2].actor_user_id, null);
    });

    test("reopening notifies each recipient once per channel", async () => {
        await pool.query(
            "INSERT INTO project_members (project_id, user_id) VALUES ($1, $2)",
            [monitor.project_id, member.id]
        );
        const incident = await openAndResolve();
        const before = await getNotifications();
        assert.equal(before.length, 4);

        // More failures than needed must not notify again.
        await fail(6);

        const added = (await getNotifications()).slice(before.length);
        assert.deepEqual(added.map((item) => [item.recipient, item.channel]), [
            ["member", "EMAIL"], ["member", "IN_APP"],
            ["owner", "EMAIL"], ["owner", "IN_APP"]
        ]);
        assert.ok(added.every((item) =>
            item.incident_id === incident.id && /still DOWN/.test(item.title)
        ));
        assert.deepEqual(
            await eventTypes(incident.id), ["CREATED", "RESOLVED", "REOPENED"]
        );
    });

    test("a success in between restarts the count", async () => {
        await openAndResolve();
        await fail(2);
        await succeed(1);
        await fail(2);
        assert.equal((await getIncidents())[0].status, "RESOLVED");

        await fail(1);
        assert.equal((await getIncidents())[0].status, "OPEN");
    });

    test("recovery keeps it resolved, a later outage creates a new incident", async () => {
        const first = await openAndResolve();
        const notifications = (await getNotifications()).length;

        await succeed(2);
        const [afterRecovery] = await getIncidents();
        assert.equal(afterRecovery.status, "RESOLVED");
        assert.equal(afterRecovery.resolved_by_user_id, owner.id);
        assert.deepEqual(await eventTypes(first.id), ["CREATED", "RESOLVED"]);
        assert.equal((await getNotifications()).length, notifications);

        await fail(3);
        const incidents = await getIncidents();
        assert.deepEqual(incidents.map((item) => item.status), ["RESOLVED", "OPEN"]);
        assert.notEqual(incidents[1].id, first.id);
        assert.deepEqual(await eventTypes(first.id), ["CREATED", "RESOLVED"]);
    });

    test("a reopened incident behaves like any other", async () => {
        await fail(3);
        const [{ id }] = await getIncidents();
        assert.equal((await act(id, "acknowledge")).status, 200);
        await resolve(id);
        await fail(3);

        // It must be acknowledged again; the timeline keeps the first time.
        assert.equal((await getIncidents())[0].acknowledged_at, null);
        assert.equal((await act(id, "acknowledge")).status, 200);

        await resolve(id);
        await fail(3);
        await succeed(2);

        assert.equal((await getIncidents()).length, 1);
        assert.equal((await getIncidents())[0].status, "RESOLVED");
        assert.deepEqual(await eventTypes(id), [
            "CREATED", "ACKNOWLEDGED", "RESOLVED", "REOPENED",
            "ACKNOWLEDGED", "RESOLVED", "REOPENED", "RESOLVED"
        ]);
    });

    test("a monitor that is down without any incident gets a new one", async () => {
        await pool.query("UPDATE monitors SET current_status = 'DOWN' WHERE id = $1", [monitor.id]);

        await fail(3);

        const incidents = await getIncidents();
        assert.deepEqual(incidents.map((item) => item.status), ["OPEN"]);
        assert.deepEqual(await eventTypes(incidents[0].id), ["CREATED"]);
    });

    // The state after resolving the newer of two duplicates for migration 006.
    test("an older active incident is kept, not a newer resolved one", async () => {
        await fail(3);
        const [active] = await getIncidents();
        await pool.query(
            `INSERT INTO incidents (project_id, monitor_id, title, status, resolved_at)
             VALUES ($1, $2, 'Duplicate', 'RESOLVED', NOW())`,
            [monitor.project_id, monitor.id]
        );

        await fail(3);

        assert.deepEqual(
            (await getIncidents()).map((item) => item.status), ["OPEN", "RESOLVED"]
        );
        assert.deepEqual(await eventTypes(active.id), ["CREATED"]);
    });

    test("strangers cannot resolve and do not reset the counter", async () => {
        await fail(3);
        const [incident] = await getIncidents();

        assert.equal((await act(incident.id, "resolve", stranger)).status, 404);

        const { rows } = await pool.query(
            "SELECT consecutive_failures FROM monitors WHERE id = $1", [monitor.id]
        );
        assert.equal(rows[0].consecutive_failures, 3);
        assert.equal((await getIncidents())[0].status, "OPEN");
    });

    describe("concurrency", () => {
        // While a worker holds the monitor, manual resolve must wait for it
        // without holding the incident. Otherwise both wait for each other.
        test("manual resolve locks the monitor before the incident", async () => {
            await fail(3);
            const [incident] = await getIncidents();
            const worker = await pool.connect();

            try {
                await worker.query("BEGIN");
                await worker.query("SELECT 1 FROM monitors WHERE id = $1 FOR UPDATE", [monitor.id]);

                let finished = false;
                const resolving = act(incident.id, "resolve").finally(() => { finished = true; });

                let waiting = false;
                for (let attempt = 0; attempt < 100 && !waiting && !finished; attempt += 1) {
                    waiting = (await pool.query(
                        `SELECT 1 FROM pg_stat_activity
                         WHERE datname = current_database() AND wait_event_type = 'Lock'`
                    )).rowCount > 0;
                    await sleep(10);
                }
                assert.ok(waiting, "Manual resolve did not wait for the monitor");

                // Fails at once if manual resolve already holds the incident.
                await worker.query(
                    "SELECT 1 FROM incidents WHERE id = $1 FOR UPDATE NOWAIT", [incident.id]
                );
                await worker.query(
                    `INSERT INTO incident_events (incident_id, event_type, created_at)
                     VALUES ($1, 'INVESTIGATING', clock_timestamp())`,
                    [incident.id]
                );
                await worker.query("COMMIT");
                assert.equal((await resolving).status, 200);

                // Manual resolve started earlier but happened later.
                assert.deepEqual(
                    await eventTypes(incident.id), ["CREATED", "INVESTIGATING", "RESOLVED"]
                );
            } finally {
                await worker.query("ROLLBACK");
                worker.release();
            }
        });

        test("two people resolving at once produce one event", async () => {
            await fail(3);
            const [incident] = await getIncidents();

            const responses = await Promise.all([
                act(incident.id, "resolve"), act(incident.id, "resolve")
            ]);

            assert.deepEqual(responses.map((item) => item.status).sort(), [200, 409]);
            assert.deepEqual(await eventTypes(incident.id), ["CREATED", "RESOLVED"]);
        });

        test("checks and manual resolves at the same time stay consistent", async () => {
            await pool.query("UPDATE monitors SET failure_threshold = 1 WHERE id = $1", [monitor.id]);
            await fail(1);
            const [incident] = await getIncidents();

            for (let round = 0; round < 30; round += 1) {
                // Rejects on a deadlock or a violated constraint.
                const [, ...responses] = await Promise.all([
                    saveResult(pool, monitor.id, false),
                    act(incident.id, "resolve"),
                    act(incident.id, "acknowledge")
                ]);
                assert.ok(responses.every((item) => [200, 409].includes(item.status)),
                    responses.map((item) => item.status).join(", "));
            }

            await fail(1);
            const incidents = await getIncidents();
            assert.deepEqual(incidents.map((item) => [item.id, item.status !== "RESOLVED"]), [
                [incident.id, true]
            ]);

            // Resolved and reopened must alternate in the timeline.
            const changes = (await eventTypes(incident.id))
                .filter((type) => type === "RESOLVED" || type === "REOPENED");
            changes.forEach((type, index) =>
                assert.equal(type, index % 2 === 0 ? "RESOLVED" : "REOPENED")
            );
        });

        test("the database itself refuses a second active incident", async () => {
            await fail(3);

            await assert.rejects(pool.query(
                `INSERT INTO incidents (project_id, monitor_id, title)
                 VALUES ($1, $2, 'Second')`,
                [monitor.project_id, monitor.id]
            ), { code: "23505" });
        });
    });
});
