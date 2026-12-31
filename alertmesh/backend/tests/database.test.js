const assert = require("node:assert/strict");
const { after, before, describe, test } = require("node:test");
const { Client } = require("pg");

const { startTestApp } = require("./helpers/app");

describe("database resilience", () => {
    let app;
    let pool;
    let admin;

    // Loaded in before(): this module opens the database pool.
    let withTransaction;

    before(async () => {
        app = await startTestApp();
        pool = app.pool;
        ({ withTransaction } = require("../src/db/transaction"));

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

    describe("transactions", () => {
        before(() => pool.query("CREATE TABLE notes (id INTEGER PRIMARY KEY)"));

        const addNote = (client, id) =>
            client.query("INSERT INTO notes (id) VALUES ($1)", [id]);

        const countNotes = async (id) => (
            await pool.query("SELECT 1 FROM notes WHERE id = $1", [id])
        ).rowCount;

        // Makes one statement fail and returns the list of all statements sent.
        const failStatement = (client, failing, error) => {
            const statements = [];
            const original = client.query;

            client.query = (...args) => {
                const text = args[0].text ?? args[0];
                statements.push(text);

                return text === failing
                    ? Promise.reject(error)
                    : original.apply(client, args);
            };

            return statements;
        };

        test("commits, returns the result and reuses the connection", async () => {
            let used;

            const result = await withTransaction(async (client) => {
                used = client;
                await addNote(client, 1);
                return "done";
            });

            assert.equal(result, "done");
            assert.equal(await countNotes(1), 1);

            const next = await pool.connect();
            const listeners = next.listenerCount("error");
            next.release();
            assert.equal(next, used);
            assert.equal(listeners, 0, "Error handlers must not pile up");
        });

        test("rolls back and throws the original error", async () => {
            const failure = new Error("Something in the business logic failed");

            await assert.rejects(
                withTransaction(async (client) => {
                    await addNote(client, 2);
                    throw failure;
                }),
                (error) => error === failure
            );
            assert.equal(await countNotes(2), 0);
        });

        test("survives losing the connection halfway", async (context) => {
            // Outside tests, an uncaught error stops the process. The test
            // runner may only print a warning, so it is recorded here.
            const uncaught = [];
            const record = (error) => uncaught.push(error);
            process.on("uncaughtException", record);
            context.after(() => process.off("uncaughtException", record));

            let pid;

            await assert.rejects(withTransaction(async (client) => {
                pid = await currentPid(client);
                await addNote(client, 3);
                await killConnection(pid);
                await addNote(client, 4);
            }));

            assert.deepEqual(uncaught, []);
            assert.equal(await countNotes(3), 0);
            assert.notEqual(await currentPid(pool), pid);
        });

        test("keeps the original error and drops the connection if the rollback fails", async () => {
            const failure = new Error("Original problem");
            let pid;
            let statements;

            await assert.rejects(
                withTransaction(async (client) => {
                    pid = await currentPid(client);
                    statements = failStatement(client, "ROLLBACK", new Error("Rollback failed"));
                    throw failure;
                }),
                (error) => error === failure
            );

            assert.ok(statements.includes("ROLLBACK"));
            assert.notEqual(await currentPid(pool), pid);
        });

        // PostgreSQL answers COMMIT with ROLLBACK, and no error, in this case.
        test("does not report success when a failed query was ignored", async () => {
            await assert.rejects(
                withTransaction(async (client) => {
                    await addNote(client, 5);
                    await addNote(client, 5).catch(() => {});
                    return "looks fine";
                }),
                /not committed/
            );
            assert.equal(await countNotes(5), 0);
        });

        test("a failed commit is not retried and drops the connection", async () => {
            const failure = new Error("Connection lost during commit");
            let pid;
            let runs = 0;
            let statements;

            await assert.rejects(
                withTransaction(async (client) => {
                    runs += 1;
                    pid = await currentPid(client);
                    statements = failStatement(client, "COMMIT", failure);
                    await addNote(client, 6);
                }),
                (error) => error === failure
            );

            assert.equal(runs, 1);
            assert.equal(statements.filter((sql) => sql === "COMMIT").length, 1);
            assert.notEqual(await currentPid(pool), pid);
            assert.equal(await countNotes(6), 0);
        });
    });
});
