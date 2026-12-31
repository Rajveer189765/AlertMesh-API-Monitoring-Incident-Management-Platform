const assert = require("node:assert/strict");
const { after, before, describe, test } = require("node:test");

const { startTestApp } = require("./helpers/app");

const PASSWORD = "Str0ng!password";

describe("authentication", () => {
    let app;

    before(async () => {
        app = await startTestApp();
    });

    after(() => app.stop());

    const account = { name: "Test User", email: "user@example.com", password: PASSWORD };

    const login = (credentials) => app.request("POST", "/auth/login", {
        body: { email: account.email, password: PASSWORD, ...credentials }
    });

    const refresh = (cookie) => app.request("POST", "/auth/refresh", { cookie });

    test("registers a user without returning the password hash", async () => {
        const response = await app.request("POST", "/auth/register", { body: account });

        assert.equal(response.status, 201);
        assert.equal(response.body.user.email, account.email);
        assert.ok(!("password_hash" in response.body.user));
    });

    test("rejects duplicate emails and weak passwords", async () => {
        const duplicate = await app.request("POST", "/auth/register", {
            body: { ...account, email: "USER@example.com" }
        });
        const weak = await app.request("POST", "/auth/register", {
            body: { ...account, email: "weak@example.com", password: "password" }
        });

        assert.equal(duplicate.status, 409);
        assert.equal(weak.status, 400);
    });

    test("rejects wrong credentials", async () => {
        assert.equal((await login({ password: "wrong" })).status, 401);
        assert.equal((await login({ email: "nobody@example.com" })).status, 401);
    });

    test("protected routes need a valid access token", async () => {
        assert.equal((await app.request("GET", "/auth/me")).status, 401);
        assert.equal(
            (await app.request("GET", "/auth/me", { token: "invalid" })).status,
            401
        );
    });

    test("login, refresh rotation and logout", async () => {
        const session = await login();

        assert.equal(session.status, 200);
        assert.match(session.setCookie, /HttpOnly/);
        assert.match(session.setCookie, /Path=\/api\/auth/);

        const me = await app.request("GET", "/auth/me", {
            token: session.body.accessToken
        });
        assert.equal(me.body.user.email, account.email);

        const firstCookie = session.setCookie.split(";")[0];
        const rotated = await refresh(firstCookie);
        assert.equal(rotated.status, 200);

        // Only a hash is stored, never the token itself.
        const stored = await app.pool.query("SELECT refresh_token_hash FROM auth_sessions");
        assert.ok(stored.rows.every((row) =>
            !firstCookie.includes(row.refresh_token_hash)
        ));

        assert.equal((await refresh(firstCookie)).status, 401);

        const secondCookie = rotated.setCookie.split(";")[0];
        await app.request("POST", "/auth/logout", { cookie: secondCookie });
        assert.equal((await refresh(secondCookie)).status, 401);
    });

    test("only one of two simultaneous refreshes succeeds", async () => {
        const session = await login();
        const cookie = session.setCookie.split(";")[0];

        const responses = await Promise.all([refresh(cookie), refresh(cookie)]);

        assert.deepEqual(responses.map((item) => item.status).sort(), [200, 401]);
    });

    test("passwords over the login limit cannot be registered", {
        todo: "Phase 1: registration has no maximum, login allows 72"
    }, async () => {
        const response = await app.request("POST", "/auth/register", {
            body: {
                ...account,
                email: "long@example.com",
                password: `Aa1!${"x".repeat(80)}`
            }
        });

        assert.equal(response.status, 400);
    });

    // Runs last, because it uses up the login limit of this process.
    test("limits repeated logins", async () => {
        const statuses = [];

        for (let attempt = 0; attempt < 6; attempt += 1) {
            statuses.push((await login({ password: "wrong" })).status);
        }

        assert.equal(statuses.at(-1), 429);
    });
});
