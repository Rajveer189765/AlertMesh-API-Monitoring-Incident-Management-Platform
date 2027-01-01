const assert = require("node:assert/strict");
const { after, before, describe, test } = require("node:test");

const { createMonitor, createUser, saveResult, startTestApp } = require("./helpers/app");

const PUBLIC_MONITOR_FIELDS = [
    "consecutive_failures", "consecutive_successes", "created_at", "current_status",
    "enabled", "expected_status_code", "failure_threshold", "id", "interval_seconds",
    "last_checked_at", "method", "name", "recovery_threshold", "service_id",
    "timeout_ms", "updated_at", "url"
];

describe("API errors and responses", () => {
    let app;
    let owner;
    let monitor;

    before(async () => {
        app = await startTestApp();
        owner = await createUser(app.pool, "owner");
        monitor = await createMonitor(app.pool, owner.id, { failureThreshold: 1 });
    });

    after(() => app.stop());

    const request = (method, path, body) =>
        app.request(method, path, { token: owner.token, body });

    test("an invalid ID is a 400 on every route", async () => {
        const routes = [
            ["GET", "/projects/ID"], ["PATCH", "/projects/ID", { name: "x" }],
            ["DELETE", "/projects/ID"], ["GET", "/projects/ID/services"],
            ["POST", "/projects/ID/services", { name: "x" }],
            ["GET", "/services/ID"], ["PATCH", "/services/ID", { name: "x" }],
            ["DELETE", "/services/ID"],
            ["GET", "/monitors/ID"], ["PATCH", "/monitors/ID", { name: "x" }],
            ["DELETE", "/monitors/ID"], ["GET", "/monitors/ID/checks"],
            ["GET", "/monitors/ID/stats"], ["GET", "/monitors/ID/chart"],
            ["GET", "/incidents/ID"], ["PATCH", "/incidents/ID/acknowledge"],
            ["PATCH", "/incidents/ID/resolve"], ["PATCH", "/notifications/ID/read"]
        ];
        for (const [method, path, body] of routes) {
            for (const id of ["abc", "123", `${monitor.id}0`, "'%20OR%201=1"]) {
                const response = await request(method, path.replace("ID", id), body);
                assert.equal(response.status, 400, `${method} ${path} ${id}`);
                assert.match(response.body.message, /^Invalid (project|service|monitor|incident|notification) ID$/);
            }
        }
    });

    test("without a login an invalid ID is still a 401", async () => {
        assert.equal((await app.request("GET", "/monitors/abc")).status, 401);
    });

    test("monitor responses contain only public fields", async () => {
        const responses = [];
        const created = await request("POST", "/monitors", {
            serviceId: monitor.service_id, name: "New", url: "https://example.com"
        });
        responses.push(created.body.monitor);
        const { id } = created.body.monitor;
        await app.pool.query(
            `UPDATE monitors SET claim_token = gen_random_uuid(),
                claim_expires_at = NOW() + INTERVAL '2 minutes' WHERE id = $1`, [id]
        );
        responses.push((await request("GET", `/monitors/${id}`)).body.monitor);
        responses.push(...(await request("GET", "/monitors")).body.monitors);
        responses.push((await request("PATCH", `/monitors/${id}`, { name: "Changed" })).body.monitor);
        responses.push((await request("DELETE", `/monitors/${id}`)).body.monitor);

        assert.equal(responses.length, 6);
        for (const item of responses) {
            assert.deepEqual(Object.keys(item).sort(), PUBLIC_MONITOR_FIELDS);
        }
    });

    test("no response contains claims, hashes or email errors", async () => {
        await saveResult(app.pool, monitor.id, false);
        const incident = (await request("GET", "/incidents")).body.incidents[0];
        const { notifications } = (await request("GET", "/notifications")).body;
        const bodies = [
            await request("GET", "/auth/me"), await request("GET", "/projects"),
            await request("GET", `/projects/${monitor.project_id}/services`),
            await request("GET", `/incidents/${incident.id}`),
            await request("GET", `/monitors/${monitor.id}/checks`),
            await request("PATCH", `/incidents/${incident.id}/acknowledge`),
            await request("PATCH", `/notifications/${notifications[0].id}/read`)
        ];
        for (const { status, body } of bodies) {
            assert.equal(status, 200);
            assert.doesNotMatch(JSON.stringify(body), /claim_|password|token|"user_id"/);
        }
    });

    describe("responses are always JSON", () => {
        const raw = async (method, path, body, headers = {}) => {
            const response = await fetch(`${app.baseUrl}${path}`, {
                method, body, headers: { "Content-Type": "application/json", ...headers }
            });
            const text = await response.text();
            assert.match(response.headers.get("content-type"), /^application\/json/, text);
            return { status: response.status, body: JSON.parse(text) };
        };

        const cases = [
            ["unknown route", "GET", "/nothing", undefined, 404, /not found/i],
            ["unknown method", "PUT", "/projects", undefined, 404, /not found/i],
            ["broken JSON", "POST", "/auth/login", '{"email": ', 400, /not valid JSON/],
            ["a body over 100 kB", "POST", "/auth/login", JSON.stringify({ email: "x".repeat(200000) }), 413, /too large/],
            ["a broken URL", "GET", "/monitors/%E0%A4%A", undefined, 400, /Invalid request/]
        ];
        for (const [name, method, path, body, status, message] of cases) {
            test(name, async () => {
                const response = await raw(method, path, body, { Authorization: `Bearer ${owner.token}` });
                assert.equal(response.status, status);
                assert.equal(response.body.success, false);
                assert.match(response.body.message, message);
                assert.doesNotMatch(JSON.stringify(response.body), /node_modules|SyntaxError|at /);
            });
        }

        test("an unexpected error is logged, its details are not sent", async (context) => {
            const log = context.mock.method(console, "error", () => {});
            const { handleError } = require("../src/middleware/error.middleware");
            const express = require("express");
            const broken = express();
            broken.get("/", async () => { throw new Error("secret detail"); });
            broken.use(handleError);
            const server = broken.listen(0, "127.0.0.1");
            await new Promise((resolve) => server.once("listening", resolve));
            try {
                const response = await fetch(`http://127.0.0.1:${server.address().port}/`);
                assert.equal(response.status, 500);
                assert.deepEqual(await response.json(), {
                    success: false, message: "Something went wrong"
                });
                assert.equal(log.mock.callCount(), 1);
            } finally {
                server.close();
            }
        });
    });

    test("values that the database cannot handle are a 400", async () => {
        const path = `/monitors/${monitor.id}`;
        const attempts = [
            ["GET", `${path}/checks?offset=99999999999999999999`],
            ["GET", `${path}/checks?limit=5abc`],
            ["GET", `${path}/checks?limit=0`],
            ["GET", `${path}/checks?offset=-1`],
            ["GET", `${path}/stats?period=constructor`],
            ["GET", `${path}/chart?period=constructor`],
            ["GET", `${path}/stats?period=24h&period=7d`],
            ["GET", "/notifications?offset=99999999999999999999"],
            ["POST", "/projects", { name: "a\0b" }],
            ["POST", "/projects", { name: "ok", description: "a\0b" }],
            ["PATCH", `/projects/${monitor.project_id}`, { timezone: "a\0b" }],
            ["POST", `/projects/${monitor.project_id}/services`, { name: "a\0b" }],
            ["PATCH", `/services/${monitor.service_id}`, { description: "a\0b" }],
            ["PATCH", path, { name: "a\0b" }],
            ["PATCH", path, { url: "https://example.com/\0" }]
        ];
        for (const [method, target, body] of attempts) {
            const response = await request(method, target, body);
            assert.equal(response.status, 400, `${method} ${target} ${JSON.stringify(body)}`);
        }
        const name = await app.request("POST", "/auth/register", {
            body: { name: "a\0b", email: "nul@example.com", password: "Str0ng!password" }
        });
        assert.equal(name.status, 400);
    });

    test("valid history queries keep working", async () => {
        const path = `/monitors/${monitor.id}`;
        const checks = await request("GET", `${path}/checks`);
        assert.deepEqual(
            [checks.body.pagination.limit, checks.body.pagination.offset], [20, 0]
        );
        for (const query of ["checks?limit=100&offset=5", "stats", "stats?period=7d", "chart?period=30d"]) {
            assert.equal((await request("GET", `${path}/${query}`)).status, 200, query);
        }
    });

    test("an outage writes no debug logs", async (context) => {
        const log = context.mock.method(console, "log", () => {});
        const second = await createMonitor(app.pool, owner.id, { failureThreshold: 1 });
        await saveResult(app.pool, second.id, false);
        const lines = log.mock.calls.map((call) => String(call.arguments[0]));
        assert.deepEqual(lines.filter((line) => /DEBUG|\[NOTIFICATION/.test(line)), []);
    });
});
