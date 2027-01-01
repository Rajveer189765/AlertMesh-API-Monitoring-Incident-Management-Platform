const assert = require("node:assert/strict");
const { after, before, describe, test } = require("node:test");
const { Client } = require("pg");

const { createMonitor, createUser, saveResult, startTestApp } = require("./helpers/app");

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

    // Outside tests, an uncaught error stops the process. The test runner may
    // only print a warning, so tests that need to know record it themselves.
    const recordUncaughtErrors = (context) => {
        const uncaught = [];
        const record = (error) => uncaught.push(error);

        process.on("uncaughtException", record);
        context.after(() => process.off("uncaughtException", record));

        return uncaught;
    };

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
            const uncaught = recordUncaughtErrors(context);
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

    describe("services", () => {
        const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

        // Every service that uses a transaction, and the first table it needs.
        const operations = [
            ["refreshAccessToken", "auth_sessions", () =>
                require("../src/services/auth.service").refreshAccessToken("token")],
            ["acknowledgeIncident", "incidents", () =>
                require("../src/services/incident-api.service")
                    .acknowledgeIncident(UNKNOWN_ID, UNKNOWN_ID)],
            ["resolveIncidentManually", "incidents", () =>
                require("../src/services/incident-api.service")
                    .resolveIncidentManually(UNKNOWN_ID, UNKNOWN_ID)],
            ["claimDueMonitors", "monitors", () =>
                require("../src/services/monitor-claim.service").claimDueMonitors()],
            ["saveCheckResult", "monitors", () =>
                require("../src/services/monitoring.service")
                    .saveCheckResult({ id: UNKNOWN_ID }, { success: true })],
            ["createProject", "projects", () =>
                require("../src/services/project.service")
                    .createProject(UNKNOWN_ID, { name: "Project", timezone: "UTC" })]
        ];

        for (const [name, table, run] of operations) {
            test(`${name} survives losing its connection`, async (context) => {
                const uncaught = recordUncaughtErrors(context);
                const blocker = await pool.connect();
                let outcome;

                try {
                    // Makes the service wait in the middle of its transaction.
                    await blocker.query("BEGIN");
                    await blocker.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);

                    outcome = run().then(() => null, (error) => error);

                    let waiting;
                    await waitUntil(async () => {
                        waiting = (await admin.query(
                            `SELECT pid FROM pg_stat_activity
                             WHERE datname = current_database()
                               AND wait_event_type = 'Lock'`
                        )).rows[0];
                        return waiting;
                    }, "The service did not reach the locked table");

                    await killConnection(waiting.pid);
                } finally {
                    await blocker.query("ROLLBACK");
                    blocker.release();
                }

                // The real reason, not the follow-up error of the rollback.
                assert.equal((await outcome)?.code, "57P01");
                assert.deepEqual(uncaught, []);
                assert.equal((await pool.query("SELECT 1")).rowCount, 1);
            });
        }

        test("no email is processed when the status change is not saved", async (context) => {
            const owner = await createUser(pool, "owner");
            const monitor = await createMonitor(pool, owner.id, { failureThreshold: 1 });

            // Deferred triggers run during COMMIT, so the commit itself fails.
            await pool.query(
                `CREATE FUNCTION reject_commit() RETURNS trigger LANGUAGE plpgsql
                 AS $$ BEGIN RAISE EXCEPTION 'commit rejected'; END $$`
            );
            await pool.query(
                `CREATE CONSTRAINT TRIGGER reject_commit AFTER INSERT ON incidents
                 DEFERRABLE INITIALLY DEFERRED
                 FOR EACH ROW EXECUTE FUNCTION reject_commit()`
            );

            const notifications = require("../src/services/notification.service");
            const queries = context.mock.method(require("pg").Client.prototype, "query");
            await assert.rejects(saveResult(pool, monitor.id, false), /commit rejected/);

            // Waits for email processing, if it was started by mistake.
            await notifications.stopEmails();
            const emailQueries = queries.mock.calls.filter((call) =>
                /FOR UPDATE OF n SKIP LOCKED/.test(call.arguments[0]?.text ?? call.arguments[0])
            );
            assert.equal(emailQueries.length, 0);

            queries.mock.restore();
            await pool.query("DROP TRIGGER reject_commit ON incidents");

            const saved = await pool.query(
                `SELECT m.current_status,
                        (SELECT COUNT(*)::int FROM incidents) AS incidents,
                        (SELECT COUNT(*)::int FROM notifications) AS notifications
                 FROM monitors m WHERE m.id = $1`,
                [monitor.id]
            );
            assert.deepEqual(saved.rows, [
                { current_status: "HEALTHY", incidents: 0, notifications: 0 }
            ]);
        });
    });
});
