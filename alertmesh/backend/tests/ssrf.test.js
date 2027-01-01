const assert = require("node:assert/strict");
const dns = require("node:dns/promises");
const http = require("node:http");
const net = require("node:net");
const { after, afterEach, before, beforeEach, describe, mock, test } = require("node:test");
const { fetch } = require("undici");

const { performHealthCheck } = require("../src/services/health-check.service");
const { createPinnedDispatcher } = require("../src/utils/pinned-dispatcher");
const { validateMonitorUrl } = require("../src/utils/url-validator");

// Real public addresses, but no test ever connects to them: IP literals are
// only classified, and the fake network below redirects every connection.
const PUBLIC_IPV4 = "8.8.8.8";
const PUBLIC_IPV6 = "2001:4860:4860::8888";

const toHost = (address) => (net.isIPv6(address) ? `[${address}]` : address);

// Each call answers the next list; the last one is repeated.
const answerDns = (...answers) => mock.method(dns, "lookup", async () => {
    const addresses = answers.length > 1 ? answers.shift() : answers[0];

    return addresses.map((address) => ({ address, family: net.isIP(address) }));
});

afterEach(() => mock.restoreAll());

describe("address classification", () => {
    const findWrong = async (addresses, expected) => {
        const wrong = [];

        for (const address of addresses) {
            const result = await validateMonitorUrl(`http://${toHost(address)}/`);
            if (result.valid !== expected) wrong.push(address);
        }

        return wrong;
    };

    test("blocks the first and last address of every special IPv4 range", async () => {
        assert.deepEqual(await findWrong([
            "0.0.0.0", "0.255.255.255",
            "10.0.0.0", "10.255.255.255",
            "100.64.0.0", "100.127.255.255",
            "127.0.0.0", "127.255.255.255",
            "168.63.129.16",
            "169.254.0.0", "169.254.169.254", "169.254.255.255",
            "172.16.0.0", "172.31.255.255",
            "192.0.0.0", "192.0.0.255",
            "192.0.2.0", "192.0.2.255",
            "192.88.99.0", "192.88.99.255",
            "192.168.0.0", "192.168.255.255",
            "198.18.0.0", "198.19.255.255",
            "198.51.100.0", "198.51.100.255",
            "203.0.113.0", "203.0.113.255",
            "224.0.0.0", "239.255.255.255",
            "240.0.0.0", "255.255.255.255"
        ], false), []);
    });

    test("allows the public IPv4 addresses next to those ranges", async () => {
        assert.deepEqual(await findWrong([
            "1.0.0.0", "9.255.255.255", "11.0.0.0",
            "100.63.255.255", "100.128.0.0",
            "126.255.255.255", "128.0.0.0",
            "168.63.129.15", "168.63.129.17",
            "169.253.255.255", "169.255.0.0",
            "172.15.255.255", "172.32.0.0",
            "191.255.255.255", "192.0.1.0",
            "192.0.1.255", "192.0.3.0",
            "192.88.98.255", "192.88.100.0",
            "192.167.255.255", "192.169.0.0",
            "198.17.255.255", "198.20.0.0",
            "198.51.99.255", "198.51.101.0",
            "203.0.112.255", "203.0.114.0",
            "223.255.255.255", PUBLIC_IPV4
        ], true), []);
    });

    test("blocks other spellings of private IPv4 addresses", async () => {
        const spellings = ["2130706433", "0x7f000001", "0177.0.0.1", "127.1", "10.1"];
        assert.deepEqual(await findWrong(spellings, false), []);
    });

    test("blocks special IPv6 ranges", async () => {
        assert.deepEqual(await findWrong([
            "::", "::1", "100::1", "1fff:ffff::1",
            "2001:db8::", "2001:db8:ffff:ffff:ffff:ffff:ffff:ffff",
            "3fff::", "3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff",
            "4000::", "5f00::1",
            "fc00::", "fd00:ec2::254", "fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
            "fe80::", "febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
            "fec0::1", "ff00::", "ff02::1"
        ], false), []);
    });

    test("blocks IPv6 forms that carry an IPv4 address, even a public one", async () => {
        assert.deepEqual(await findWrong([
            // IPv4-mapped and IPv4-compatible
            "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:169.254.169.254",
            "::ffff:8.8.8.8", "::127.0.0.1", "::8.8.8.8",
            // NAT64, well-known and local-use prefixes
            "64:ff9b::7f00:1", "64:ff9b::808:808", "64:ff9b:1::1",
            // Teredo, first and last address of its reserved block
            "2001::", "2001::1", "2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff",
            // 6to4
            "2002::", "2002:7f00:1::1", "2002:808:808::1",
            // ISATAP
            "2606:4700::5efe:a00:1", "2606:4700::200:5efe:7f00:1",
            "2606:4700:1:2:0:5efe:a00:1"
        ], false), []);
    });

    test("allows public IPv6 addresses", async () => {
        assert.deepEqual(await findWrong([
            "2001:200::1", "2001:db7:ffff::1", "2001:db9::1", "2003::1",
            "2400::1", "2606:4700:4700::1111", "3fff:1000::1", PUBLIC_IPV6
        ], true), []);
    });
});

describe("URL and DNS validation", () => {
    test("rejects other schemes, credentials and invalid URLs", async () => {
        const lookup = answerDns([PUBLIC_IPV4]);

        for (const [url, reason] of [
            ["ftp://public.test/", "UNSUPPORTED_PROTOCOL"],
            ["file:///etc/passwd", "UNSUPPORTED_PROTOCOL"],
            ["javascript:alert(1)", "UNSUPPORTED_PROTOCOL"],
            ["gopher://public.test/", "UNSUPPORTED_PROTOCOL"],
            ["http://user:secret@public.test/", "URL_CONTAINS_CREDENTIALS"],
            ["https://user@public.test/", "URL_CONTAINS_CREDENTIALS"],
            ["not a url", "INVALID_URL"]
        ]) {
            const result = await validateMonitorUrl(url);
            assert.deepEqual([result.valid, result.reason], [false, reason], url);
        }

        assert.equal(lookup.mock.callCount(), 0);
    });

    test("accepts public hosts over HTTP and HTTPS", async () => {
        answerDns([PUBLIC_IPV4, PUBLIC_IPV6]);

        for (const url of ["http://public.test/", "https://public.test:8443/a?b=c"]) {
            assert.deepEqual(await validateMonitorUrl(url), {
                valid: true, reason: null, addresses: [PUBLIC_IPV4, PUBLIC_IPV6]
            });
        }
    });

    test("rejects a host if any of its addresses is not public", async () => {
        for (const answer of [
            [PUBLIC_IPV4, "10.0.0.1"],
            ["10.0.0.1", PUBLIC_IPV4],
            [PUBLIC_IPV4, PUBLIC_IPV6, "::1"],
            [PUBLIC_IPV4, "::ffff:127.0.0.1"],
            [PUBLIC_IPV4, "::ffff:7f00:1"],
            [PUBLIC_IPV4, "fe80::1%eth0"],
            [PUBLIC_IPV6, "2606:4700::1%eth0"]
        ]) {
            answerDns(answer);
            const result = await validateMonitorUrl("http://mixed.test/");
            assert.equal(result.reason, "BLOCKED_IP_ADDRESS", answer.join(", "));
        }
    });

    test("rejects hosts that do not resolve", async () => {
        answerDns([]);
        assert.equal(
            (await validateMonitorUrl("http://empty.test/")).reason, "DNS_RESOLUTION_FAILED"
        );
    });

    test("development mode allows only localhost itself", async (context) => {
        const previous = process.env.NODE_ENV;
        process.env.NODE_ENV = "development";
        process.env.ALLOW_LOCAL_MONITORING = "true";
        context.after(() => {
            if (previous === undefined) delete process.env.NODE_ENV;
            else process.env.NODE_ENV = previous;
            delete process.env.ALLOW_LOCAL_MONITORING;
        });

        const isValid = async (url) => (await validateMonitorUrl(url)).valid;

        answerDns(["127.0.0.1", "::1"]);
        assert.equal(await isValid("http://localhost/"), true);
        assert.equal(await isValid("http://127.0.0.1/"), true);
        assert.equal(await isValid("http://[::1]/"), true);
        assert.equal(await isValid("http://rebind.test/"), false);
        assert.equal(await isValid("http://10.0.0.1/"), false);
        assert.equal(await isValid("http://[::ffff:127.0.0.1]/"), false);

        answerDns(["127.0.0.1", "10.0.0.1"]);
        assert.equal(await isValid("http://localhost/"), false);

        process.env.NODE_ENV = "production";
        assert.equal(await isValid("http://localhost/"), false);
    });
});

describe("connections", () => {
    let server;
    let port;
    let requests;
    let connections;

    before(async () => {
        server = http.createServer((request, response) => {
            requests.push(request.url);

            if (request.url === "/redirect") {
                response.writeHead(302, { Location: `http://127.0.0.1:${port}/secret` });
            }
            response.end();
        });
        server.on("connection", () => { connections += 1; });

        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;
    });

    after(() => {
        server.closeAllConnections();
        server.close();
    });

    beforeEach(() => {
        requests = [];
        connections = 0;
    });

    // Sends every connection to the local server and pretends that it reached
    // the requested address. Returns the addresses that were asked for.
    const fakeNetwork = ({ reached } = {}) => {
        const asked = [];
        const realConnect = net.connect;

        mock.method(net, "connect", (options) => {
            let target = options.host;

            const socket = realConnect({
                ...options,
                host: "local.test",
                lookup: (_hostname, lookupOptions, callback) => {
                    const answer = (error, addresses) => {
                        if (error) return callback(error);
                        target = addresses[0].address;
                        asked.push(target);
                        return callback(null, [{ address: "127.0.0.1", family: 4 }]);
                    };

                    if (net.isIP(options.host)) {
                        return answer(null, [{ address: options.host }]);
                    }
                    return options.lookup(options.host, { ...lookupOptions, all: true }, answer);
                }
            });

            Object.defineProperty(socket, "remoteAddress", {
                get: () => reached ?? target
            });
            return socket;
        });

        return asked;
    };

    const check = (host, path = "/", expectedStatus = 200) =>
        performHealthCheck(`http://${host}:${port}${path}`, expectedStatus, 2000);

    test("a public host is checked at its validated address", async () => {
        answerDns([PUBLIC_IPV4]);
        const asked = fakeNetwork();

        const result = await check("public.test", "/health");

        assert.equal(result.success, true, result.errorMessage);
        assert.deepEqual(asked, [PUBLIC_IPV4]);
        assert.deepEqual(requests, ["/health"]);
    });

    test("public IP addresses in the URL work, IPv4 and IPv6", async () => {
        const asked = fakeNetwork();

        assert.equal((await check(PUBLIC_IPV4)).success, true);
        // A longer spelling of the same address must still match.
        assert.equal((await check("[2001:4860:4860:0:0:0:0:8888]")).success, true);
        assert.deepEqual(asked, [PUBLIC_IPV4, PUBLIC_IPV6]);
    });

    test("blocked destinations receive no connection at all", async () => {
        for (const host of [
            "127.0.0.1", "localhost", "0.0.0.0", "[::ffff:127.0.0.1]", "2130706433"
        ]) {
            const result = await check(host);
            assert.equal(result.success, false, host);
            assert.match(result.errorType, /^BLOCKED_/, host);
        }

        answerDns(["127.0.0.1"]);
        assert.equal((await check("private.test")).errorType, "BLOCKED_IP_ADDRESS");
        answerDns([PUBLIC_IPV4, "127.0.0.1"]);
        assert.equal((await check("mixed.test")).errorType, "BLOCKED_IP_ADDRESS");

        assert.equal(connections, 0);
    });

    test("DNS rebinding: the connection never uses a later DNS answer", async () => {
        const lookup = answerDns([PUBLIC_IPV4], ["127.0.0.1"]);
        const asked = fakeNetwork();

        assert.equal((await check("rebind.test")).success, true);
        assert.equal(lookup.mock.callCount(), 1);
        assert.deepEqual(asked, [PUBLIC_IPV4]);

        // The next check asks again, sees the private address and stops.
        assert.equal((await check("rebind.test")).errorType, "BLOCKED_IP_ADDRESS");
        assert.equal(connections, 1);
    });

    // The fake network reports addresses itself, so this uses a real socket.
    test("a check by host name works over a real connection", async (context) => {
        const previous = process.env.NODE_ENV;
        process.env.NODE_ENV = "development";
        process.env.ALLOW_LOCAL_MONITORING = "true";
        context.after(() => {
            if (previous === undefined) delete process.env.NODE_ENV;
            else process.env.NODE_ENV = previous;
            delete process.env.ALLOW_LOCAL_MONITORING;
        });
        answerDns(["127.0.0.1"]);

        const result = await check("localhost", "/real");

        assert.equal(result.success, true, result.errorMessage);
        assert.deepEqual(requests, ["/real"]);
    });

    test("no request is sent if the socket reached another address", async () => {
        answerDns([PUBLIC_IPV4]);

        for (const [host, reached] of [
            ["public.test", "10.0.0.5"],
            ["public.test", "8.8.4.4"],
            [PUBLIC_IPV4, "127.0.0.1"],
            [`[${PUBLIC_IPV6}]`, "::1"]
        ]) {
            fakeNetwork({ reached });
            const result = await check(host);
            mock.restoreAll();
            answerDns([PUBLIC_IPV4]);

            assert.equal(result.success, false, `${host} -> ${reached}`);
            assert.equal(result.errorType, "BLOCKED_IP_ADDRESS");
        }

        assert.ok(connections > 0);
        assert.deepEqual(requests, []);
    });

    test("redirects are reported but never followed", async () => {
        answerDns([PUBLIC_IPV4]);
        const asked = fakeNetwork();

        const result = await check("public.test", "/redirect");
        assert.equal(result.success, false);
        assert.equal(result.statusCode, 302);

        assert.equal((await check("public.test", "/redirect", 302)).success, true);
        assert.deepEqual(asked, [PUBLIC_IPV4, PUBLIC_IPV4]);
        assert.deepEqual(requests, ["/redirect", "/redirect"]);
    });

    test("the pinned dispatcher refuses any other host name", async (context) => {
        const dispatcher = createPinnedDispatcher("pinned.test", ["127.0.0.1"]);
        context.after(() => dispatcher.close());

        const allowed = await fetch(`http://pinned.test:${port}/`, { dispatcher });
        assert.equal(allowed.status, 200);

        await assert.rejects(fetch(`http://other.test:${port}/`, { dispatcher }));
        assert.equal(requests.length, 1);
    });

    // The first TLS message carries the host name, so no certificate is needed.
    test("HTTPS keeps the host name while using the pinned address", async (context) => {
        let firstMessage;
        const tcp = net.createServer((socket) => {
            socket.on("error", () => {});
            socket.once("data", (data) => {
                firstMessage = data;
                socket.destroy();
            });
        });
        await new Promise((resolve) => tcp.listen(0, "127.0.0.1", resolve));

        const dispatcher = createPinnedDispatcher("secure.test", ["127.0.0.1"]);
        context.after(async () => {
            await dispatcher.close();
            tcp.close();
        });

        await assert.rejects(
            fetch(`https://secure.test:${tcp.address().port}/`, { dispatcher })
        );
        assert.ok(firstMessage.includes("secure.test"));
    });
});
