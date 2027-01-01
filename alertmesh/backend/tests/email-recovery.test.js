const assert = require("node:assert/strict");
const { after, before, beforeEach, describe, test } = require("node:test");

const { createMonitor, createUser, startTestApp } = require("./helpers/app");
const { startMailServer } = require("./helpers/smtp");

const NOW = "2026-06-15T12:00:00.000Z";

describe("pending email recovery", () => {
    let app;
    let pool;
    let mail;
    let monitor;
    let processNextEmail;

    before(async () => {
        app = await startTestApp();
        pool = app.pool;
        mail = await startMailServer();
        Object.assign(process.env, mail.environment);

        ({ processNextEmail } = require("../src/services/notification.service"));
        const owner = await createUser(pool, "owner");
        monitor = await createMonitor(pool, owner.id);
    });

    after(async () => {
        mail.stop();
        await app.stop();
    });

    beforeEach(async () => {
        await pool.query("DELETE FROM notifications");
        mail.received = [];
        mail.beforeAccept = null;
        mail.refuse = false;
        delete process.env.EMAIL_RECOVERY_WINDOW_MINUTES;
    });

    const addEmail = async (title, createdAt, overrides = {}) => pool.query(
        `INSERT INTO notifications
            (project_id, user_id, channel, title, message, created_at, status, error_message)
         SELECT id, owner_id, $2, $3, 'Message', $4, $5, $6 FROM projects WHERE id = $1`,
        [
            monitor.project_id, overrides.channel ?? "EMAIL", title, createdAt,
            overrides.status ?? "PENDING", overrides.errorMessage ?? null
        ]
    );

    const processAll = async () => {
        while (await processNextEmail({ now: NOW }));
    };

    const read = async () => Object.fromEntries((await pool.query(
        "SELECT * FROM notifications ORDER BY title"
    )).rows.map((row) => [row.title, row]));

    test("sends emails younger than one hour, expires all others", async () => {
        await addEmail("new", NOW);
        await addEmail("just-in-time", "2026-06-15T11:00:00.001Z");
        await addEmail("exactly-one-hour", "2026-06-15T11:00:00.000Z");
        await addEmail("old", "2026-06-14T00:00:00.000Z");

        await processAll();

        const rows = await read();
        assert.deepEqual([...mail.received].sort(), ["just-in-time", "new"]);
        assert.equal(rows.new.status, "SENT");
        assert.equal(rows["just-in-time"].status, "SENT");
        assert.ok(rows.new.sent_at);

        for (const title of ["exactly-one-hour", "old"]) {
            assert.equal(rows[title].status, "FAILED");
            assert.match(rows[title].error_message, /^Expired: not sent within 60 minutes/);
            assert.equal(rows[title].sent_at, null);
        }
        assert.match(rows.old.error_message, /2026-06-14T00:00:00Z/);
    });

    test("the time zone of the database session does not matter", async () => {
        await addEmail("kolkata", "2026-06-15T16:45:00+05:30"); // 11:15 UTC
        await addEmail("too-old", "2026-06-15T16:15:00+05:30"); // 10:45 UTC
        await pool.query(`ALTER DATABASE ${process.env.DB_NAME} SET timezone = 'Asia/Kolkata'`);
        const { Client } = require("pg");
        const client = new Client({
            host: process.env.DB_HOST, port: Number(process.env.DB_PORT),
            database: process.env.DB_NAME, user: process.env.DB_USER,
            password: process.env.DB_PASSWORD
        });
        await client.connect();
        const original = pool.connect;
        client.release = () => {};
        pool.connect = async () => client;

        try {
            assert.equal((await client.query("SHOW timezone")).rows[0].TimeZone, "Asia/Kolkata");
            await processAll();
        } finally {
            pool.connect = original;
            await client.end();
        }

        const rows = await read();
        assert.equal(rows.kolkata.status, "SENT");
        assert.equal(rows["too-old"].status, "FAILED");
        assert.match(rows["too-old"].error_message, /2026-06-15T10:45:00Z/);
    });

    test("the window can be configured", async () => {
        process.env.EMAIL_RECOVERY_WINDOW_MINUTES = "5";
        await addEmail("four", "2026-06-15T11:56:00Z");
        await addEmail("five", "2026-06-15T11:55:00Z");

        await processAll();

        const rows = await read();
        assert.equal(rows.four.status, "SENT");
        assert.match(rows.five.error_message, /within 5 minutes/);
    });

    test("an invalid window is an error, not a guess", async () => {
        await addEmail("waiting", NOW);

        for (const value of ["0", "-5", "abc", "1.5", "99999999"]) {
            process.env.EMAIL_RECOVERY_WINDOW_MINUTES = value;
            await assert.rejects(processNextEmail({ now: NOW }), /EMAIL_RECOVERY_WINDOW_MINUTES/);
        }
        assert.equal((await read()).waiting.status, "PENDING");
    });

    test("flags and logs missing and invalid timestamps", async (context) => {
        const log = context.mock.method(console, "error", () => {});
        await pool.query("ALTER TABLE notifications ALTER COLUMN created_at DROP NOT NULL");
        context.after(async () => {
            await pool.query("DELETE FROM notifications");
            await pool.query("ALTER TABLE notifications ALTER COLUMN created_at SET NOT NULL");
        });

        await addEmail("missing", null);
        await addEmail("infinite", "infinity");
        await addEmail("minus-infinite", "-infinity");
        await addEmail("future", "2026-06-15T12:30:00Z");
        await addEmail("good", NOW);

        await processAll();

        const rows = await read();
        const logged = log.mock.calls.map((call) => call.arguments.join(" "));

        for (const title of ["missing", "infinite", "minus-infinite", "future"]) {
            assert.equal(rows[title].status, "FAILED", title);
            assert.match(rows[title].error_message, /^Invalid creation time/, title);
            assert.ok(logged.some((line) => line.includes(rows[title].id)), title);
        }
        assert.equal(rows.good.status, "SENT");
        assert.deepEqual(mail.received, ["good"]);
    });

    test("keeps history: earlier reasons, other channels and final states", async () => {
        await addEmail("with-reason", "2026-06-15T09:00:00Z", { errorMessage: "Earlier problem" });
        await addEmail("sent-before", "2026-06-15T09:00:00Z", { status: "SENT" });
        await addEmail("failed-before", "2026-06-15T09:00:00Z", {
            status: "FAILED", errorMessage: "Mailbox full"
        });
        await addEmail("in-app", "2026-06-15T09:00:00Z", { channel: "IN_APP" });
        const before = await read();

        await processAll();

        const rows = await read();
        assert.match(rows["with-reason"].error_message, /^Earlier problem; Expired/);
        for (const title of ["sent-before", "failed-before", "in-app"]) {
            assert.deepEqual(rows[title], before[title]);
        }
        assert.equal(Object.keys(rows).length, 4);
    });

    test("parallel processing handles every email exactly once", async () => {
        for (let index = 0; index < 8; index += 1) await addEmail(`email-${index}`, NOW);
        mail.beforeAccept = () => new Promise((resolve) => setTimeout(resolve, 50));

        await Promise.all([processAll(), processAll(), processAll(), processAll()]);

        assert.equal(mail.received.length, 8);
        assert.equal(new Set(mail.received).size, 8);
    });

    test("an email in progress is skipped, not waited for", async () => {
        await addEmail("only", NOW);
        let accept;
        mail.beforeAccept = () => new Promise((resolve) => { accept = resolve; });

        const first = processNextEmail({ now: NOW });
        while (!accept) await new Promise((resolve) => setTimeout(resolve, 5));

        assert.equal(await processNextEmail({ now: NOW }), false);
        assert.equal((await read()).only.status, "PENDING");
        accept();
        assert.equal(await first, true);
        assert.equal((await read()).only.status, "SENT");
    });

    test("a rejected email fails with its reason and is not retried", async () => {
        await addEmail("refused", NOW);
        mail.refuse = true;

        await processAll();

        const { refused } = await read();
        assert.equal(refused.status, "FAILED");
        assert.match(refused.error_message, /mailbox unavailable/);
        assert.equal(await processNextEmail({ now: NOW }), false);
    });

    // Must be the last test: stopping is final.
    test("an email that was not sent yet when the shutdown began stays pending", async () => {
        await addEmail("too-late", NOW);

        const processing = processNextEmail({ now: NOW });
        require("../src/services/notification.service").stopEmails();

        assert.equal(await processing, false);
        assert.deepEqual(mail.received, []);
        assert.equal((await read())["too-late"].status, "PENDING");
    });
});
