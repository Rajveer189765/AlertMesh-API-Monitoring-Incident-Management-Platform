const assert = require("node:assert/strict");
const { after, afterEach, before, beforeEach, describe, test } = require("node:test");

const { createUser, startTestApp } = require("./helpers/app");
const { startProcess, waitUntil } = require("./helpers/process");

describe("API process shutdown", () => {
    let app;
    let owner;
    let server;
    let baseUrl;
    let blocker;

    before(async () => {
        app = await startTestApp();
        owner = await createUser(app.pool, "owner");
    });

    after(() => app.stop());

    beforeEach(async () => {
        // Requests for projects wait until this transaction ends.
        blocker = await app.pool.connect();
        await blocker.query("BEGIN");
        await blocker.query("LOCK TABLE projects IN ACCESS EXCLUSIVE MODE");
    });

    afterEach(async () => {
        await server.kill();
        await blocker.query("ROLLBACK");
        blocker.release();
    });

    const start = async (timeoutSeconds) => {
        server = startProcess("src/server.js", {
            PORT: "0", SHUTDOWN_TIMEOUT_SECONDS: timeoutSeconds
        });
        await server.waitForOutput(/running on port [1-9]\d*/);
        const [, port] = /running on port (\d+)/.exec(server.getOutput());
        baseUrl = `http://127.0.0.1:${port}/api`;
    };

    const getProjects = () => fetch(`${baseUrl}/projects`, {
        headers: { Authorization: `Bearer ${owner.token}` }
    });

    const waitForBlockedRequest = () => waitUntil(async () => (await app.pool.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`
    )).rowCount > 0, () => "The request did not reach the database");

    test("without requests it stops at once, also with idle connections", async () => {
        await start("5");
        assert.equal((await fetch(`${baseUrl}/health/db`)).status, 200);

        const started = Date.now();
        server.signal("SIGINT");
        assert.equal(await server.waitForExit(), 0);
        assert.ok(Date.now() - started < 2000);
    });

    test("running requests finish before the database is closed", async () => {
        await start("5");
        const response = getProjects();
        await waitForBlockedRequest();

        server.signal("SIGTERM");
        await server.waitForOutput(/shutting down/i);
        server.signal("SIGTERM");
        await server.waitForOutput(/already shutting down/i);
        await assert.rejects(fetch(`${baseUrl}/health`), "New connections are refused");

        await blocker.query("ROLLBACK");
        assert.equal((await response).status, 200);
        assert.equal(await server.waitForExit(), 0);
    });

    test("a request that takes too long does not block the shutdown", async () => {
        await start("1");
        const response = getProjects().catch((error) => error);
        await waitForBlockedRequest();

        server.signal("SIGTERM");

        assert.equal(await server.waitForExit(), 1);
        assert.ok((await response) instanceof Error);
    });
});
