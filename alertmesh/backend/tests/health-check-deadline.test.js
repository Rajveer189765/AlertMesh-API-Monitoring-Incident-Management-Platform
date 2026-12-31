const assert = require("node:assert/strict");
const dns = require("node:dns/promises");
const http = require("node:http");
const net = require("node:net");
const { after, afterEach, before, beforeEach, describe, mock, test } = require("node:test");

const { performHealthCheck } = require("../src/services/health-check.service");

const LOOPBACK = [{ address: "127.0.0.1", family: 4 }];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe("health check deadline", () => {
    let server;
    let requests;
    let previousEnvironment;

    before(async () => {
        // The development switch that allows a local target.
        previousEnvironment = process.env.NODE_ENV;
        process.env.NODE_ENV = "development";
        process.env.ALLOW_LOCAL_MONITORING = "true";

        server = http.createServer((request, response) => {
            requests.push(request.url);

            if (request.url === "/silent") return;
            if (request.url === "/endless-body") {
                response.write("first part");
                return;
            }
            response.end();
        });

        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    });

    after(() => {
        if (previousEnvironment === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousEnvironment;
        delete process.env.ALLOW_LOCAL_MONITORING;

        server.closeAllConnections();
        server.close();
    });

    beforeEach(() => { requests = []; });
    afterEach(() => mock.restoreAll());

    const timedCheck = async (path, timeoutMs) => {
        const started = performance.now();
        const result = await performHealthCheck(
            `http://localhost:${server.address().port}${path}`, 200, timeoutMs
        );

        return { result, elapsed: performance.now() - started };
    };

    const assertTimedOut = ({ result, elapsed }, timeoutMs) => {
        assert.equal(result.success, false);
        assert.equal(result.errorType, "TIMEOUT");
        assert.ok(elapsed < timeoutMs + 300, `Took ${Math.round(elapsed)} ms`);
    };

    test("a DNS server that never answers", { timeout: 3000 }, async () => {
        mock.method(dns, "lookup", () => new Promise(() => {}));

        assertTimedOut(await timedCheck("/", 200), 200);
    });

    test("a late DNS answer opens no connection", { timeout: 3000 }, async () => {
        mock.method(dns, "lookup", async () => {
            await sleep(300);
            return LOOPBACK;
        });

        assertTimedOut(await timedCheck("/", 100), 100);
        await sleep(400);
        assert.deepEqual(requests, []);
    });

    test("DNS and the request share one deadline", { timeout: 5000 }, async () => {
        mock.method(dns, "lookup", async () => {
            await sleep(700);
            return LOOPBACK;
        });

        // Two separate limits would allow 700 + 1000 ms.
        assertTimedOut(await timedCheck("/silent", 1000), 1000);
        assert.deepEqual(requests, ["/silent"]);
    });

    test("a connection that is never established", { timeout: 3000 }, async () => {
        mock.method(dns, "lookup", async () => LOOPBACK);
        const sockets = [];
        mock.method(net, "connect", () => {
            sockets.push(new net.Socket());
            return sockets.at(-1);
        });

        assertTimedOut(await timedCheck("/", 200), 200);
        assert.ok(sockets.every((socket) => socket.destroyed));
    });

    test("a server that accepts the request but never responds", { timeout: 3000 }, async () => {
        mock.method(dns, "lookup", async () => LOOPBACK);

        assertTimedOut(await timedCheck("/silent", 200), 200);
    });

    test("an endless body does not delay the result", { timeout: 3000 }, async () => {
        mock.method(dns, "lookup", async () => LOOPBACK);

        const { result, elapsed } = await timedCheck("/endless-body", 2000);
        assert.equal(result.success, true);
        assert.ok(elapsed < 1000, `Took ${Math.round(elapsed)} ms`);
    });
});
