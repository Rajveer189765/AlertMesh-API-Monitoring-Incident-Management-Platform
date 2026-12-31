const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, afterEach, before, beforeEach, describe, test } = require("node:test");
const { Client } = require("pg");

const { getStatus, migrate } = require("../src/db/migrator");
const { readSchema } = require("../src/db/schema-inspector");
const { MIGRATIONS_DIRECTORY, createTestDatabase } = require("./helpers/database");
const { createMonitor, createUser } = require("./helpers/app");

const NAME = "006_one_active_incident_per_monitor.sql";
const ACTIVE = ["OPEN", "ACKNOWLEDGED", "INVESTIGATING"];

describe("migration 006: one active incident per monitor", () => {
    let database;
    let client;
    let owner;
    let folder;

    // Later migrations are left out, so they cannot change what is tested here.
    const copyMigrations = (name, lastVersion) => {
        const target = path.join(folder, name);
        fs.mkdirSync(target);

        fs.readdirSync(MIGRATIONS_DIRECTORY)
            .filter((file) => file.slice(0, 3) <= lastVersion)
            .forEach((file) => fs.copyFileSync(
                path.join(MIGRATIONS_DIRECTORY, file), path.join(target, file)
            ));

        return target;
    };

    let upTo005;
    let upTo006;

    before(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), "alertmesh-006-"));
        upTo005 = copyMigrations("005", "005");
        upTo006 = copyMigrations("006", "006");
    });

    after(() => fs.rmSync(folder, { recursive: true, force: true }));

    beforeEach(async () => {
        process.env.JWT_SECRET = "test-only-secret";
        database = await createTestDatabase({ migrated: false });
        client = new Client(database.config);
        await client.connect();

        await migrate(client, upTo005);
        owner = await createUser(client, "owner");
    });

    afterEach(async () => {
        await client.end();
        await database.drop();
    });

    const addIncident = async (monitor, status) => (await client.query(
        `INSERT INTO incidents (project_id, monitor_id, title, status)
         VALUES ($1, $2, 'Incident', $3) RETURNING id`,
        [monitor.project_id, monitor.id, status]
    )).rows[0].id;

    // xmin changes when a row is rewritten, even with identical values.
    const snapshot = async () => ({
        schema: await readSchema(client),
        incidents: (await client.query("SELECT *, xmin::text FROM incidents ORDER BY id")).rows,
        monitors: (await client.query("SELECT *, xmin::text FROM monitors ORDER BY id")).rows,
        history: (await client.query("SELECT * FROM schema_migrations ORDER BY version")).rows
    });

    const run = () => migrate(client, upTo006);

    test("a database without duplicates gets the index", async () => {
        const monitor = await createMonitor(client, owner.id);
        await addIncident(monitor, "RESOLVED");
        await addIncident(monitor, "RESOLVED");
        await addIncident(monitor, "OPEN");
        await addIncident(await createMonitor(client, owner.id), "OPEN");

        assert.deepEqual(await run(), [NAME]);
        assert.deepEqual(await run(), []);

        for (const status of ACTIVE) {
            await assert.rejects(addIncident(monitor, status), { code: "23505" });
        }
        await addIncident(monitor, "RESOLVED");
    });

    test("duplicates stop it, are all reported, and nothing changes", async () => {
        const first = await createMonitor(client, owner.id);
        const second = await createMonitor(client, owner.id);
        const healthy = await createMonitor(client, owner.id);

        const duplicates = [
            await addIncident(first, "OPEN"),
            await addIncident(first, "ACKNOWLEDGED"),
            await addIncident(second, "OPEN"),
            await addIncident(second, "OPEN"),
            await addIncident(second, "INVESTIGATING")
        ];
        const unaffected = [
            await addIncident(first, "RESOLVED"),
            await addIncident(healthy, "OPEN")
        ];
        const before = await snapshot();

        await assert.rejects(run(), (error) => {
            assert.match(error.message, /006_.* failed and was rolled back/);
            assert.match(error.message, /2 monitor\(s\) have more than one active incident/);

            for (const id of [first.id, second.id, ...duplicates]) {
                assert.ok(error.message.includes(id), `Missing: ${id}`);
            }
            for (const id of [healthy.id, ...unaffected]) {
                assert.ok(!error.message.includes(id), `Not a duplicate: ${id}`);
            }
            return true;
        });

        assert.deepEqual(await snapshot(), before);
        const status = await getStatus(client, upTo006);
        assert.equal(status.migrations.find((item) => item.name === NAME).state, "pending");
    });

    test("it can run again after the duplicates were resolved by hand", async () => {
        const monitor = await createMonitor(client, owner.id);
        const kept = await addIncident(monitor, "OPEN");
        const extra = await addIncident(monitor, "OPEN");

        await assert.rejects(run(), /more than one active incident/);
        await client.query(
            "UPDATE incidents SET status = 'RESOLVED', resolved_at = NOW() WHERE id = $1",
            [extra]
        );

        assert.deepEqual(await run(), [NAME]);
        const { rows } = await client.query(
            "SELECT id FROM incidents WHERE status <> 'RESOLVED'"
        );
        assert.deepEqual(rows, [{ id: kept }]);
    });

    test("it adds only the index to the schema", async () => {
        const before = await readSchema(client, ["schema_migrations"]);
        await run();
        const after = await readSchema(client, ["schema_migrations"]);

        const added = after.incidents.indexes.filter(
            (index) => !before.incidents.indexes.includes(index)
        );
        assert.equal(added.length, 1);
        assert.match(added[0], /^CREATE UNIQUE INDEX idx_incidents_one_active_per_monitor/);

        after.incidents.indexes = before.incidents.indexes;
        assert.deepEqual(after, before);
    });
});
