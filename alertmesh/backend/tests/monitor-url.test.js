const assert = require("node:assert/strict");
const dns = require("node:dns/promises");
const { after, before, describe, test } = require("node:test");

const { createMonitor, createUser, startTestApp } = require("./helpers/app");

describe("monitor URL validation in the API", () => {
    let app;
    let owner;
    let stranger;
    let monitor;

    before(async () => {
        app = await startTestApp();
        owner = await createUser(app.pool, "owner");
        stranger = await createUser(app.pool, "stranger");
        monitor = await createMonitor(app.pool, owner.id);
    });

    after(() => app.stop());

    const create = (url, { token } = owner) => app.request("POST", "/monitors", {
        token, body: { serviceId: monitor.service_id, name: "New", url }
    });

    const update = (body, { token } = owner) => app.request(
        "PATCH", `/monitors/${monitor.id}`, { token, body }
    );

    const answerDns = (context, answer) =>
        context.mock.method(dns, "lookup", async () => answer());

    const countMonitors = async () => (
        await app.pool.query("SELECT COUNT(*)::int AS total FROM monitors")
    ).rows[0].total;

    const REJECTED = [
        "ftp://public.test/",
        "javascript:alert(1)",
        "http://user:secret@public.test/",
        "http://localhost/",
        "http://127.0.0.1/",
        "http://10.0.0.1/",
        "http://169.254.169.254/latest/meta-data",
        "http://[::ffff:127.0.0.1]/",
        "http://[2002:7f00:1::1]/"
    ];

    test("creating rejects unsafe URLs and stores nothing", async () => {
        const before = await countMonitors();

        for (const url of REJECTED) {
            const response = await create(url);

            assert.equal(response.status, 400, url);
            assert.equal(response.body.errors[0].field, "url");
            assert.ok(!JSON.stringify(response.body).includes("secret"));
        }

        assert.equal(await countMonitors(), before);
    });

    test("updating rejects unsafe URLs and keeps the old one", async () => {
        for (const url of REJECTED) {
            assert.equal((await update({ name: "Changed", url })).status, 400, url);
        }

        const { rows } = await app.pool.query(
            "SELECT name, url FROM monitors WHERE id = $1", [monitor.id]
        );
        assert.deepEqual(rows, [{ name: monitor.name, url: monitor.url }]);
    });

    test("rejects hosts with any private address", async (context) => {
        answerDns(context, () => [
            { address: "8.8.8.8", family: 4 },
            { address: "10.0.0.1", family: 4 }
        ]);

        assert.equal((await create("http://mixed.test/")).status, 400);
        assert.equal((await update({ url: "http://mixed.test/" })).status, 400);
    });

    test("accepts public HTTP and HTTPS URLs", async () => {
        for (const url of ["http://8.8.8.8/", "https://public.test:8443/health?full=1"]) {
            const response = await create(url);
            assert.equal(response.status, 201, url);
            assert.equal(response.body.monitor.url, url);
        }

        const updated = await update({ url: "https://public.test/v2" });
        assert.equal(updated.body.monitor.url, "https://public.test/v2");
    });

    // A DNS outage must not stop people from working. Every check validates again.
    test("a host that does not resolve right now can still be saved", async (context) => {
        answerDns(context, () => { throw new Error("ENOTFOUND"); });

        assert.equal((await create("https://not-yet.test/")).status, 201);
    });

    test("changes without a URL need no lookup", async (context) => {
        const lookup = answerDns(context, () => []);

        assert.equal((await update({ enabled: false })).status, 200);
        assert.equal(lookup.mock.callCount(), 0);
    });

    test("a stranger gets 404 and triggers no lookup", async (context) => {
        const lookup = answerDns(context, () => []);

        assert.equal((await create("http://public.test/", stranger)).status, 404);
        assert.equal((await update({ url: "http://public.test/" }, stranger)).status, 404);
        assert.equal(lookup.mock.callCount(), 0);
    });
});
