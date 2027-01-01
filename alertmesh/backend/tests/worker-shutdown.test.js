const assert = require("node:assert/strict");
const http = require("node:http");
const { after, afterEach, before, beforeEach, describe, test } = require("node:test");

const { createMonitor, createUser, startTestApp } = require("./helpers/app");
const { startProcess, waitUntil } = require("./helpers/process");
const { startMailServer } = require("./helpers/smtp");

const WORKER = "src/workers/monitor.worker.js";

describe("worker process", () => {
    let app;
    let pool;
    let owner;
    let mail;
    let server;
    let baseUrl;
    let workers;

    // The monitored server. Requests wait here until a test answers them.
    let waiting;
    let answerAtOnce;
    let requests;

    before(async () => {
        app = await startTestApp();
        pool = app.pool;
        owner = await createUser(pool, "owner");
        mail = await startMailServer();

        server = http.createServer((request, response) => {
            requests += 1;
            response.statusCode = 503;
            if (answerAtOnce) response.end();
            else waiting.push(response);
        });
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
        server.closeAllConnections();
        server.close();
        mail.stop();
        await app.stop();
    });

    beforeEach(async () => {
        await pool.query("DELETE FROM notifications");
        await pool.query("DELETE FROM projects");
        mail.received = [];
        mail.beforeAccept = null;
        waiting = [];
        answerAtOnce = false;
        requests = 0;
        workers = [];
    });

    afterEach(() => Promise.all(workers.map((worker) => worker.kill())));

    const startWorker = (environment = {}) => {
        const worker = startProcess(WORKER, {
            NODE_ENV: "development",
            ALLOW_LOCAL_MONITORING: "true",
            SHUTDOWN_TIMEOUT_SECONDS: "5",
            ...mail.environment,
            ...environment
        });
        workers.push(worker);
        return worker;
    };

    const addMonitor = async () => {
        const monitor = await createMonitor(pool, owner.id, {
            url: `${baseUrl}/health`, failureThreshold: 1
        });
        await pool.query("UPDATE monitors SET timeout_ms = 30000 WHERE id = $1", [monitor.id]);
        return monitor;
    };

    const addEmail = async (title) => (await pool.query(
        `INSERT INTO notifications (project_id, user_id, channel, title, message)
         SELECT id, owner_id, 'EMAIL', $1, 'Message' FROM projects LIMIT 1
         RETURNING id`,
        [title]
    )).rows[0].id;

    const readMonitor = async (id) => (await pool.query(
        `SELECT claim_token AS token, last_checked_at IS NOT NULL AS checked,
                (SELECT COUNT(*)::int FROM monitor_checks WHERE monitor_id = m.id) AS checks
         FROM monitors m WHERE id = $1`,
        [id]
    )).rows[0];

    const emailStates = async () => (await pool.query(
        "SELECT title, status FROM notifications WHERE channel = 'EMAIL' ORDER BY title"
    )).rows.map((row) => `${row.title}: ${row.status}`);

    const waitForRequest = (count = 1) => waitUntil(
        () => requests >= count, () => `Only ${requests} requests`
    );
    const waitForMail = (count = 1) => waitUntil(
        () => mail.received.length >= count, () => `Only ${mail.received.length} emails`
    );

    // No project means no work; emails need a project, so this disables checks.
    const addProjectWithoutWork = async () => {
        const monitor = await addMonitor();
        await pool.query("UPDATE monitors SET enabled = FALSE WHERE id = $1", [monitor.id]);
    };

    test("importing the worker does not start it", async () => {
        const worker = require("../src/workers/monitor.worker");
        assert.equal(typeof worker.createWorker, "function");
        await addMonitor();
        await new Promise((resolve) => setTimeout(resolve, 200));
        assert.equal(requests, 0);
    });

    for (const signal of ["SIGTERM", "SIGINT"]) {
        test(`${signal} while idle stops at once`, async () => {
            const worker = startWorker();
            await worker.waitForOutput(/No monitors due/);

            const started = Date.now();
            worker.signal(signal);

            assert.equal(await worker.waitForExit(), 0);
            assert.ok(Date.now() - started < 2000, "It must not finish its pause first");
        });
    }

    test("a running check is finished and saved, nothing new is started", async () => {
        const monitor = await addMonitor();
        const worker = startWorker();
        await waitForRequest();

        worker.signal("SIGTERM");
        await worker.waitForOutput(/shutting down/i);
        const late = await addMonitor();
        waiting[0].end();

        assert.equal(await worker.waitForExit(), 0);
        assert.deepEqual(await readMonitor(monitor.id), { token: null, checked: true, checks: 1 });
        assert.deepEqual(await readMonitor(late.id), { token: null, checked: false, checks: 0 });

        // The check opened an incident. Its email waits for the next worker.
        assert.deepEqual(await emailStates(), ["AlertMesh: Monitor is DOWN: PENDING"]);
        assert.deepEqual(mail.received, []);
    });

    test("at the deadline, unfinished checks are released for other workers", async () => {
        const monitor = await addMonitor();
        const worker = startWorker({ SHUTDOWN_TIMEOUT_SECONDS: "1" });
        await waitForRequest();
        assert.notEqual((await readMonitor(monitor.id)).token, null);

        worker.signal("SIGTERM");

        assert.equal(await worker.waitForExit(), 1);
        assert.deepEqual(await readMonitor(monitor.id), { token: null, checked: false, checks: 0 });

        const { claimDueMonitors } = require("../src/services/monitor-claim.service");
        assert.equal((await claimDueMonitors(1))[0].id, monitor.id);
    });

    test("a claim that now belongs to another worker is not released", async () => {
        const monitor = await addMonitor();
        const worker = startWorker({ SHUTDOWN_TIMEOUT_SECONDS: "1" });
        await waitForRequest();
        const other = "00000000-0000-4000-8000-000000000000";
        await pool.query("UPDATE monitors SET claim_token = $2 WHERE id = $1", [monitor.id, other]);

        worker.signal("SIGTERM");

        assert.equal(await worker.waitForExit(), 1);
        assert.equal((await readMonitor(monitor.id)).token, other);
    });

    test("a second signal does not interrupt the shutdown", async () => {
        const monitor = await addMonitor();
        const worker = startWorker();
        await waitForRequest();

        worker.signal("SIGTERM");
        await worker.waitForOutput(/shutting down/i);
        worker.signal("SIGINT");
        worker.signal("SIGTERM");
        await worker.waitForOutput(/already shutting down/i);
        waiting[0].end();

        assert.equal(await worker.waitForExit(), 0);
        assert.deepEqual(await readMonitor(monitor.id), { token: null, checked: true, checks: 1 });
    });

    test("the current email is finished, the next one is not started", async () => {
        await addProjectWithoutWork();
        await addEmail("first");
        await addEmail("second");
        let accept;
        mail.beforeAccept = () => new Promise((resolve) => { accept = resolve; });

        const worker = startWorker();
        await waitForMail();
        worker.signal("SIGTERM");
        await worker.waitForOutput(/shutting down/i);
        accept();

        assert.equal(await worker.waitForExit(), 0);
        assert.deepEqual(await emailStates(), ["first: SENT", "second: PENDING"]);
        assert.deepEqual(mail.received, ["first"]);
    });

    test("an email cut off by the deadline is sent by the next worker", async () => {
        await addProjectWithoutWork();
        await addEmail("slow");
        mail.beforeAccept = () => new Promise(() => {});

        const first = startWorker({ SHUTDOWN_TIMEOUT_SECONDS: "1" });
        await waitForMail();
        first.signal("SIGTERM");
        assert.equal(await first.waitForExit(), 1);
        assert.deepEqual(await emailStates(), ["slow: PENDING"]);

        mail.beforeAccept = null;
        startWorker();
        await waitUntil(
            async () => (await emailStates())[0] === "slow: SENT", () => "Not recovered"
        );
    });

    // At-least-once delivery: a duplicate is accepted, a lost alert is not.
    test("after a crash the email is sent again", async () => {
        await addProjectWithoutWork();
        await addEmail("important");
        mail.beforeAccept = () => new Promise(() => {});

        const first = startWorker();
        await waitForMail();
        await first.kill();
        assert.deepEqual(await emailStates(), ["important: PENDING"]);

        mail.beforeAccept = null;
        startWorker();
        await waitUntil(
            async () => (await emailStates())[0] === "important: SENT", () => "Not recovered"
        );
        assert.deepEqual(mail.received, ["important", "important"]);
    });

    test("two workers never send the same email", async () => {
        await addProjectWithoutWork();
        const titles = Array.from({ length: 12 }, (_, index) => `email-${index + 10}`);
        for (const title of titles) await addEmail(title);
        // Long enough for both workers to take part.
        mail.beforeAccept = () => new Promise((resolve) => setTimeout(resolve, 150));

        const both = [startWorker(), startWorker()];
        await waitUntil(
            async () => (await emailStates()).every((state) => state.endsWith("SENT")),
            () => "Not all emails were sent"
        );

        assert.deepEqual([...mail.received].sort(), titles);
        assert.ok(both.every((worker) => /Email notification sent/.test(worker.getOutput())),
            "Both workers must take part");
    });

    test("a backlog is processed without pauses, ten at a time", async () => {
        for (let index = 0; index < 25; index += 1) await addMonitor();
        let most = 0;

        startWorker({ SMTP_HOST: "" });
        const started = Date.now();
        await waitUntil(async () => {
            most = Math.max(most, waiting.length);
            // Answer a batch only once all of it has arrived.
            if (waiting.length === Math.min(10, 25 - (requests - waiting.length))) {
                waiting.splice(0).forEach((response) => response.end());
            }
            const { rows } = await pool.query("SELECT COUNT(*)::int AS total FROM monitor_checks");
            return rows[0].total === 25;
        }, () => `${requests} requests in 8 seconds`);

        assert.ok(Date.now() - started < 4500, "Three batches, no pause in between");
        assert.equal(most, 10);
    });
});
