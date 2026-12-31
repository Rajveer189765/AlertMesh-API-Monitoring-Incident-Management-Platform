const assert = require("node:assert/strict");
const { after, before, describe, test } = require("node:test");
const { Client } = require("pg");

const { startTestApp } = require("./helpers/app");

describe("database resilience", () => {
    let app;
    let pool;
    let admin;

    before(async () => {
        app = await startTestApp();
        pool = app.pool;

        // A separate connection, used to cut the ones that belong to the pool.
        admin = new Client({
            host: process.env.DB_HOST,
            port: Number(process.env.DB_PORT),
            database: process.env.DB_NAME,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD
        });
        await admin.connect();
    });

    after(async () => {
        await admin.end();
        await app.stop();
    });

    const waitUntil = async (condition, message) => {
        const deadline = Date.now() + 5000;

        while (!(await condition())) {
            if (Date.now() > deadline) throw new Error(message);
            await new Promise((resolve) => setTimeout(resolve, 10));
        }
    };

    // Returns once the server has really closed the connection.
    const killConnection = async (pid) => {
        await admin.query("SELECT pg_terminate_backend($1)", [pid]);
        await waitUntil(async () => {
            const result = await admin.query(
                "SELECT 1 FROM pg_stat_activity WHERE pid = $1", [pid]
            );
            return result.rowCount === 0;
        }, "The connection was not closed in time");
    };

    const currentPid = async (client) => (
        await client.query("SELECT pg_backend_pid() AS pid")
    ).rows[0].pid;

    describe("connection pool", () => {
        test("survives losing an idle connection, without logging secrets", async (context) => {
            const log = context.mock.method(console, "error", () => {});
            const pid = await currentPid(pool);

            await killConnection(pid);
            await waitUntil(() => log.mock.callCount() > 0, "The loss was not logged");

            const output = JSON.stringify(log.mock.calls.map((call) => call.arguments));
            assert.match(output, /57P01/);
            assert.ok(log.mock.calls.every((call) =>
                call.arguments.every((argument) => typeof argument === "string")
            ), "Only text may be logged: the error object contains the client");

            assert.notEqual(await currentPid(pool), pid);
            assert.equal((await app.request("GET", "/health/db")).status, 200);
        });

        test("limits how long queries and transactions may take", async () => {
            const { rows } = await pool.query(
                `SELECT current_setting('statement_timeout') AS statement,
                        current_setting('idle_in_transaction_session_timeout') AS idle`
            );

            assert.deepEqual(rows, [{ statement: "30s", idle: "30s" }]);
            // The client limit must be longer, so the server can cancel first.
            assert.equal(pool.options.query_timeout, 35000);
        });

        test("an exhausted pool fails instead of waiting forever", { timeout: 15000 }, async () => {
            const clients = await Promise.all(
                Array.from({ length: pool.options.max }, () => pool.connect())
            );

            try {
                await assert.rejects(pool.query("SELECT 1"), /timeout/i);
            } finally {
                clients.forEach((client) => client.release());
            }

            assert.equal((await pool.query("SELECT 1")).rowCount, 1);
        });
    });
});
