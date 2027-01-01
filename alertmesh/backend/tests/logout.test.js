const assert = require("node:assert/strict");
const { after, before, describe, test } = require("node:test");

const { createUser, startTestApp } = require("./helpers/app");

// Logout wins over a refresh, in whatever order the server handles them.
describe("logout during a refresh", () => {
    let app;
    let services;
    let count = 0;

    before(async () => {
        app = await startTestApp();
        services = require("../src/services/auth.service");
    });

    after(() => app.stop());

    const signIn = async () => {
        const bcrypt = require("bcrypt");
        count += 1;
        const user = await createUser(app.pool, `user-${count}`);
        await app.pool.query("UPDATE users SET password_hash = $2 WHERE id = $1", [
            user.id, await bcrypt.hash("password", 4)
        ]);
        const login = () => services.loginUser({
            email: `user-${count}@example.com`, password: "password"
        });
        return { id: user.id, login, refreshToken: (await login()).refreshToken };
    };

    const activeSessions = async (userId) => (await app.pool.query(
        `SELECT COUNT(*)::int AS total FROM auth_sessions
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId]
    )).rows[0].total;

    const invalid = /Invalid refresh token/;

    test("the refresh was first: its new token is revoked too", async () => {
        const { id, refreshToken } = await signIn();
        const second = await services.refreshAccessToken(refreshToken);
        const third = await services.refreshAccessToken(second.refreshToken);

        // The browser sent its logout before it received the new cookies.
        await services.logoutUser(refreshToken);

        await assert.rejects(services.refreshAccessToken(third.refreshToken), invalid);
        assert.equal(await activeSessions(id), 0);
    });

    test("the logout was first: the refresh fails", async () => {
        const { id, refreshToken } = await signIn();
        await services.logoutUser(refreshToken);
        await assert.rejects(services.refreshAccessToken(refreshToken), invalid);
        assert.equal(await activeSessions(id), 0);
    });

    test("at the same moment: nothing stays signed in", async () => {
        for (let round = 0; round < 10; round += 1) {
            const { id, refreshToken } = await signIn();
            await Promise.allSettled([
                services.refreshAccessToken(refreshToken).then(
                    (result) => services.refreshAccessToken(result.refreshToken)
                ),
                services.logoutUser(refreshToken)
            ]);
            assert.equal(await activeSessions(id), 0, `round ${round}`);
        }
    });

    test("other devices stay signed in", async () => {
        const { id, login, refreshToken } = await signIn();
        const other = await login();
        await services.logoutUser(refreshToken);
        assert.ok(await services.refreshAccessToken(other.refreshToken));
        assert.equal(await activeSessions(id), 1);
    });

    test("unknown and missing tokens are ignored", async () => {
        await services.logoutUser(undefined);
        await services.logoutUser("unknown");
    });
});
