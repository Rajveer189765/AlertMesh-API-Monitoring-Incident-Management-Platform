const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { after, before, describe, test } = require("node:test");

const { createUser, startTestApp } = require("./helpers/app");
const { startProcess } = require("./helpers/process");

const SECRET = "0123456789abcdef0123456789abcdef";
const valid = {
    NODE_ENV: "development", JWT_SECRET: SECRET,
    DB_HOST: "127.0.0.1", DB_PORT: "5434", DB_NAME: "x_test", DB_USER: "x", DB_PASSWORD: "x"
};
const production = { ...valid, NODE_ENV: "production", CORS_ORIGIN: "https://app.example.com" };

const load = () => require("../src/config/env");
const problems = (env, options) => load().checkEnvironment(env, options).errors;

describe("environment check", () => {
    test("valid settings have no errors or warnings", () => {
        for (const env of [valid, production]) {
            assert.deepEqual(load().checkEnvironment(env), { errors: [], warnings: [] });
        }
    });

    test("all missing variables are listed at once", () => {
        const text = problems({ NODE_ENV: "development" }).join("\n");
        for (const name of ["JWT_SECRET", "DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD"]) {
            assert.match(text, new RegExp(name));
        }
    });

    const invalid = [
        [valid, "JWT_SECRET", ["", "   "]],
        [production, "JWT_SECRET", ["short", "x".repeat(31), " ".repeat(40)]],
        [valid, "NODE_ENV", ["prod", "Production"]],
        [valid, "PORT", ["abc", "-1", "70000", "1.5"]],
        [valid, "DB_PORT", ["abc", "0", "70000"]],
        [valid, "CORS_ORIGIN", [
            "*", "null", "example.com", "ftp://example.com", "http://a.com/", "http://a.com/path",
            "http://a.com,*", "http://a.com,,http://b.com", "http://user:pw@a.com"
        ]],
        [production, "CORS_ORIGIN", ["", "http://app.example.com"]],
        [valid, "TRUST_PROXY", ["true", "-1", "1.5", "99", "abc", "10.0.0.0/99", "10.0.0.1,abc"]],
        [valid, "SMTP_SECURE", ["True", "1"], { api: false }],
        [valid, "SMTP_PORT", ["abc", "0"], { api: false }],
        [valid, "SHUTDOWN_TIMEOUT_SECONDS", ["abc", "0", "-5", "601", "1.5", "20s", " "]],
        [valid, "SHUTDOWN_TIMEOUT_SECONDS", ["abc", "0", "601"], { api: false }],
        [valid, "EMAIL_RECOVERY_WINDOW_MINUTES", ["abc", "0", "-5", "10081", "1.5", "1h", " "], { api: false }]
    ];
    for (const [env, name, values, options] of invalid) {
        const process = options ? "worker" : "API";
        test(`${env.NODE_ENV}, ${process}: rejects wrong values of ${name}`, () => {
            for (const value of values) {
                const errors = problems({ ...env, [name]: value }, options);
                assert.equal(errors.length, 1, `${name}=${value}: ${errors}`);
                assert.match(errors[0], new RegExp(`^${name} `));
            }
        });
    }

    test("optional time limits may be missing, empty or at their limits", () => {
        const names = { SHUTDOWN_TIMEOUT_SECONDS: 600, EMAIL_RECOVERY_WINDOW_MINUTES: 10080 };
        for (const [name, max] of Object.entries(names)) {
            for (const value of [undefined, "", "1", String(max)]) {
                for (const api of [true, false]) {
                    assert.deepEqual(problems({ ...valid, [name]: value }, { api }), []);
                }
            }
        }
    });

    test("the API ignores the email setting of the worker", () => {
        assert.deepEqual(problems({ ...valid, EMAIL_RECOVERY_WINDOW_MINUTES: "abc" }), []);
    });

    test("messages never contain a secret", () => {
        const { errors } = load().checkEnvironment({
            ...production, JWT_SECRET: "hunter2", DB_PORT: "hunter2", CORS_ORIGIN: "http://u:hunter2@a.com",
            SHUTDOWN_TIMEOUT_SECONDS: "hunter2"
        });
        assert.equal(errors.length, 4);
        assert.doesNotMatch(errors.join(), /hunter2/);
    });

    test("development only warns about a short secret", () => {
        const { errors, warnings } = load().checkEnvironment({ ...valid, JWT_SECRET: "short" });
        assert.deepEqual(errors, []);
        assert.match(warnings[0], /^JWT_SECRET /);
    });

    test("warns if NODE_ENV is unset, because cookies are then not Secure", () => {
        for (const NODE_ENV of [undefined, ""]) {
            const { errors, warnings } = load().checkEnvironment({ ...valid, NODE_ENV });
            assert.deepEqual(errors, []);
            assert.equal(warnings.length, 1);
            assert.match(warnings[0], /^NODE_ENV is not set.*Secure/);
        }
    });

    test("warns if the frontend uses https but cookies are not Secure", () => {
        const CORS_ORIGIN = "http://localhost:5173,https://app.example.com";
        for (const NODE_ENV of ["development", "test", undefined]) {
            const { errors, warnings } = load().checkEnvironment({ ...valid, NODE_ENV, CORS_ORIGIN });
            assert.deepEqual(errors, []);
            assert.equal(warnings.length, 1, "one warning, not two");
            assert.match(warnings[0], /^NODE_ENV .*Secure/);
        }
        assert.deepEqual(load().checkEnvironment(production).warnings, []);
    });

    test("normal development and the worker get no cookie warning", () => {
        const local = { ...valid, CORS_ORIGIN: "http://localhost:5173" };
        assert.deepEqual(load().checkEnvironment(local).warnings, []);
        const { warnings } = load().checkEnvironment({ ...valid, NODE_ENV: "" }, { api: false });
        assert.deepEqual(warnings, []);
    });

    test("only production uses Secure cookies", () => {
        const { usesSecureCookies } = load();
        assert.equal(usesSecureCookies({ NODE_ENV: "production" }), true);
        for (const NODE_ENV of ["development", "test", "", undefined]) {
            assert.equal(usesSecureCookies({ NODE_ENV }), false);
        }
    });

    test("the worker needs no API settings", () => {
        const { JWT_SECRET, ...env } = production;
        assert.ok(JWT_SECRET);
        delete env.CORS_ORIGIN;
        assert.deepEqual(problems(env, { api: false }), []);
    });

    test("reads origins and proxies", () => {
        const { getCorsOrigins, getTrustProxy } = load();
        assert.deepEqual(getCorsOrigins({}), ["http://localhost:5173"]);
        assert.deepEqual(
            getCorsOrigins({ CORS_ORIGIN: "https://a.com, https://b.com:8443" }),
            ["https://a.com", "https://b.com:8443"]
        );
        assert.equal(getTrustProxy({}), false);
        assert.equal(getTrustProxy({ TRUST_PROXY: "false" }), false);
        assert.equal(getTrustProxy({ TRUST_PROXY: "1" }), 1);
        assert.deepEqual(
            getTrustProxy({ TRUST_PROXY: "loopback, 10.0.0.0/8, ::1" }),
            ["loopback", "10.0.0.0/8", "::1"]
        );
    });
});

describe("startup", () => {
    const empty = Object.fromEntries(Object.keys(valid).map((name) => [name, ""]));

    for (const entry of ["src/server.js", "src/workers/monitor.worker.js"]) {
        test(`${entry} stops with a clear message`, async () => {
            const child = startProcess(entry, { ...empty, PORT: "0" });
            assert.equal(await child.waitForExit(), 1);
            assert.match(child.getOutput(), /DB_HOST is required/);
            assert.doesNotMatch(child.getOutput(), /running on port|worker started|at Object/);
        });
    }

    test("wrong time limits are listed together with other problems", async () => {
        const wrong = {
            ...valid, PORT: "0", DB_PORT: "abc",
            SHUTDOWN_TIMEOUT_SECONDS: "soon", EMAIL_RECOVERY_WINDOW_MINUTES: "0"
        };
        const expected = {
            "src/server.js": ["DB_PORT", "SHUTDOWN_TIMEOUT_SECONDS"],
            "src/workers/monitor.worker.js": [
                "DB_PORT", "SHUTDOWN_TIMEOUT_SECONDS", "EMAIL_RECOVERY_WINDOW_MINUTES"
            ]
        };
        for (const [entry, names] of Object.entries(expected)) {
            const child = startProcess(entry, wrong);
            assert.equal(await child.waitForExit(), 1);
            const output = child.getOutput();
            assert.deepEqual([...output.matchAll(/^ {2}- (\w+)/gm)].map((match) => match[1]), names);
            assert.doesNotMatch(output, /soon|running on port|worker started|\n {4}at /);
        }
    });

    test("the API shows the cookie warning and still starts", async () => {
        const child = startProcess("src/server.js", { ...valid, NODE_ENV: "", PORT: "0" });
        try {
            await child.waitForOutput(/running on port \d+/);
            assert.match(child.getOutput(), /Warning: NODE_ENV is not set/);
        } finally {
            await child.kill();
        }
    });

    test("a port that is in use is reported", async () => {
        const first = startProcess("src/server.js", { ...valid, PORT: "0" });
        try {
            await first.waitForOutput(/running on port \d+/);
            const [, port] = /port (\d+)/.exec(first.getOutput());
            const second = startProcess("src/server.js", { ...valid, PORT: port });
            assert.notEqual(await second.waitForExit(), 0);
            assert.match(second.getOutput(), /EADDRINUSE/);
        } finally {
            await first.kill();
        }
    });
});

// app.js reads its settings when it is loaded, so each case is a new process
// state: a fresh copy of the modules.
describe("settings in the running API", () => {
    let app;
    let user;

    before(async () => {
        Object.assign(process.env, {
            CORS_ORIGIN: "https://a.example.com,https://b.example.com", TRUST_PROXY: "1"
        });
        app = await startTestApp();
        user = await createUser(app.pool, "user");
    });

    after(async () => {
        delete process.env.CORS_ORIGIN;
        delete process.env.TRUST_PROXY;
        await app.stop();
    });

    test("only the configured origins are allowed", async () => {
        const allowed = async (origin) => {
            const response = await fetch(`${app.baseUrl}/health`, { headers: { Origin: origin } });
            return response.headers.get("access-control-allow-origin");
        };
        assert.equal(await allowed("https://a.example.com"), "https://a.example.com");
        assert.equal(await allowed("https://b.example.com"), "https://b.example.com");
        for (const origin of ["https://evil.example.com", "http://localhost:5173", "https://a.example.com.evil.com", "null"]) {
            assert.equal(await allowed(origin), null, origin);
        }
    });

    test("rate limits count the client behind one proxy, and it cannot lie", async () => {
        const logout = (forwarded) => fetch(`${app.baseUrl}/auth/logout`, {
            method: "POST", headers: { "X-Forwarded-For": forwarded }
        });
        const statuses = [];
        for (let index = 0; index < 11; index += 1) {
            // The proxy adds the last address; the client can invent the others.
            statuses.push((await logout(`1.1.1.${index}, 8.8.8.8`)).status);
        }
        assert.equal(statuses.at(-1), 429);
        assert.equal((await logout("8.8.4.4")).status, 200);
    });

    test("access tokens must use the expected algorithm", async () => {
        const status = async (algorithm) => (await app.request("GET", "/auth/me", {
            token: jwt.sign({ userId: user.id }, process.env.JWT_SECRET, { algorithm })
        })).status;
        assert.equal(await status("HS256"), 200);
        assert.equal(await status("HS512"), 401);
    });
});
