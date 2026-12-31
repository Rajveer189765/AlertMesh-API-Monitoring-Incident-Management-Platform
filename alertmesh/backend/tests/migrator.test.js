const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, afterEach, beforeEach, describe, test } = require("node:test");
const { Client } = require("pg");

const {
    baseline,
    calculateChecksum,
    getStatus,
    loadMigrations,
    migrate
} = require("../src/db/migrator");
const { readSchema } = require("../src/db/schema-inspector");
const expectedBaseline = require("../src/db/baseline-001-005.json");
const {
    MIGRATIONS_DIRECTORY,
    createTestDatabase,
    parseTestUrl
} = require("./helpers/database");

const temporaryFolders = [];

function createMigrationFolder(files) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "alertmesh-migrations-"));
    temporaryFolders.push(folder);

    for (const [name, sql] of Object.entries(files)) {
        fs.writeFileSync(path.join(folder, name), sql);
    }

    return folder;
}

after(() => {
    temporaryFolders.forEach((folder) =>
        fs.rmSync(folder, { recursive: true, force: true })
    );
});

describe("migration files", () => {
    test("line endings do not change the checksum, content does", () => {
        assert.equal(calculateChecksum("A;\r\nB;"), calculateChecksum("A;\nB;"));
        assert.notEqual(calculateChecksum("A;"), calculateChecksum("B;"));
    });

    test("migrations 001-005 are unchanged", () => {
        const checksums = Object.fromEntries(
            loadMigrations(MIGRATIONS_DIRECTORY)
                .filter((item) => item.version <= "005")
                .map((item) => [item.name, item.checksum])
        );

        assert.deepEqual(checksums, expectedBaseline.checksums);
    });

    test("rejects bad names, duplicate versions and transaction control", () => {
        assert.throws(
            () => loadMigrations(createMigrationFolder({ "first.sql": "" })),
            /Invalid migration file name/
        );
        assert.throws(
            () => loadMigrations(createMigrationFolder({
                "001_a.sql": "", "001_b.sql": ""
            })),
            /Duplicate migration version/
        );
        assert.throws(
            () => loadMigrations(createMigrationFolder({
                "001_a.sql": "SELECT 1;\nCOMMIT;"
            })),
            /contains BEGIN\/COMMIT/
        );
    });

    test("allows BEGIN inside a function body", () => {
        const folder = createMigrationFolder({
            "001_a.sql": "DO $$\nBEGIN\n  PERFORM 1;\nEND $$;"
        });

        assert.equal(loadMigrations(folder).length, 1);
    });
});

describe("test database safety check", () => {
    test("refuses databases that are not named _test or not local", () => {
        assert.throws(
            () => parseTestUrl("postgres://u:p@127.0.0.1:5432/alertmesh"),
            /does not end in "_test"/
        );
        assert.throws(
            () => parseTestUrl("postgres://u:p@db.example.com/alertmesh_test"),
            /not a local host/
        );
    });
});

describe("migrator", () => {
    let database;
    let client;

    const connect = async () => {
        const connection = new Client(database.config);
        await connection.connect();
        return connection;
    };

    const tableNames = async () => Object.keys(await readSchema(client));

    // Recreates how the existing databases were built: SQL run by hand.
    const applyByHand = async (upTo = "005") => {
        for (const item of loadMigrations(MIGRATIONS_DIRECTORY)) {
            if (item.version <= upTo) await client.query(item.sql);
        }
    };

    beforeEach(async () => {
        database = await createTestDatabase({ migrated: false });
        client = await connect();
    });

    afterEach(async () => {
        await client.end();
        await database.drop();
    });

    test("builds a fresh database, and a second run does nothing", async () => {
        const first = await migrate(client, MIGRATIONS_DIRECTORY);
        const second = await migrate(client, MIGRATIONS_DIRECTORY);

        assert.deepEqual(
            first,
            loadMigrations(MIGRATIONS_DIRECTORY).map((item) => item.name)
        );
        assert.deepEqual(second, []);
    });

    test("the baseline snapshot equals what 001-005 really create", async () => {
        await applyByHand();
        assert.deepEqual(await readSchema(client), expectedBaseline.schema);
    });

    test("a failing migration is rolled back completely", async () => {
        const folder = createMigrationFolder({
            "001_good.sql": "CREATE TABLE good (id INT);",
            "002_bad.sql": "CREATE TABLE half (id INT); SELECT * FROM missing;"
        });

        await assert.rejects(migrate(client, folder), /002_bad.sql failed/);

        assert.deepEqual(await tableNames(), ["good", "schema_migrations"]);

        const status = await getStatus(client, folder);
        assert.deepEqual(
            status.migrations.map((item) => item.state),
            ["applied", "pending"]
        );
    });

    test("two runners at once apply each migration exactly once", async () => {
        const second = await connect();

        try {
            const results = await Promise.all([
                migrate(client, MIGRATIONS_DIRECTORY),
                migrate(second, MIGRATIONS_DIRECTORY)
            ]);

            assert.deepEqual(
                results.flat().sort(),
                loadMigrations(MIGRATIONS_DIRECTORY).map((item) => item.name)
            );
        } finally {
            await second.end();
        }
    });

    test("stops when an applied file was edited", async () => {
        await migrate(client, createMigrationFolder({ "001_a.sql": "SELECT 1;" }));

        const edited = createMigrationFolder({
            "001_a.sql": "SELECT 2;",
            "002_b.sql": "CREATE TABLE b (id INT);"
        });

        await assert.rejects(migrate(client, edited), (error) => {
            assert.match(error.details[0], /changed after it was applied/);
            return true;
        });
        assert.deepEqual(await tableNames(), ["schema_migrations"]);
    });

    test("stops when a new migration has an older number", async () => {
        await migrate(client, createMigrationFolder({ "002_b.sql": "SELECT 1;" }));

        await assert.rejects(
            migrate(client, createMigrationFolder({
                "001_a.sql": "SELECT 1;",
                "002_b.sql": "SELECT 1;"
            })),
            (error) => /older than the latest/.test(error.details[0])
        );
    });

    test("refuses to migrate existing tables without a baseline", async () => {
        await applyByHand();

        await assert.rejects(
            migrate(client, MIGRATIONS_DIRECTORY),
            /Run the baseline command first/
        );
        assert.ok(!(await tableNames()).includes("schema_migrations"));
    });

    test("status never writes", async () => {
        await applyByHand();
        const status = await getStatus(client, MIGRATIONS_DIRECTORY);

        assert.equal(status.needsBaseline, true);
        assert.ok(!(await tableNames()).includes("schema_migrations"));
    });

    test("baseline without confirmation is a dry run", async () => {
        await applyByHand();

        const result = await baseline(
            client, MIGRATIONS_DIRECTORY, expectedBaseline
        );

        assert.equal(result.recorded, false);
        assert.ok(!(await tableNames()).includes("schema_migrations"));
    });

    test("baseline refuses a different database name", async () => {
        await applyByHand();

        await assert.rejects(
            baseline(client, MIGRATIONS_DIRECTORY, expectedBaseline, {
                confirmDatabase: "another_database"
            }),
            /does not match the connected database/
        );
        assert.ok(!(await tableNames()).includes("schema_migrations"));
    });

    test("baseline records history and leaves data and tables untouched", async () => {
        await applyByHand();
        await client.query(
            "INSERT INTO users (name, email) VALUES ('Existing', 'existing@example.com')"
        );

        const readUsers = async () =>
            (await client.query("SELECT *, xmin::text FROM users")).rows;
        const usersBefore = await readUsers();

        const result = await baseline(
            client, MIGRATIONS_DIRECTORY, expectedBaseline,
            { confirmDatabase: database.name }
        );

        assert.equal(result.names.length, 5);
        // xmin changes when a row is rewritten, even with identical values.
        assert.deepEqual(await readUsers(), usersBefore);
        assert.deepEqual(
            await readSchema(client, ["schema_migrations"]),
            expectedBaseline.schema
        );

        const status = await getStatus(client, MIGRATIONS_DIRECTORY);
        assert.ok(status.migrations
            .slice(0, 5)
            .every((item) => item.state === "baselined"));

        // From here on the database behaves like any other migrated one.
        assert.deepEqual(status.problems, []);
        await migrate(client, MIGRATIONS_DIRECTORY);

        await assert.rejects(
            baseline(client, MIGRATIONS_DIRECTORY, expectedBaseline),
            /already has migration history/
        );
    });

    test("baseline refuses a database where a migration is missing", async () => {
        await applyByHand("004");

        await assert.rejects(
            baseline(client, MIGRATIONS_DIRECTORY, expectedBaseline, {
                confirmDatabase: database.name
            }),
            (error) => {
                assert.deepEqual(error.details, [
                    "Missing column: monitors.claim_token"
                ]);
                return true;
            }
        );
        assert.ok(!(await tableNames()).includes("schema_migrations"));
    });

    test("baseline detects different types and missing indexes, allows extras", async () => {
        await applyByHand();
        await client.query("CREATE TABLE notes (id INT)");

        const dryRun = await baseline(
            client, MIGRATIONS_DIRECTORY, expectedBaseline
        );
        assert.deepEqual(dryRun.warnings, ["Extra table: notes"]);

        await client.query(`
            ALTER TABLE users ALTER COLUMN name TYPE TEXT;
            DROP INDEX idx_monitors_enabled;
        `);

        await assert.rejects(
            baseline(client, MIGRATIONS_DIRECTORY, expectedBaseline),
            (error) => {
                assert.equal(error.details.length, 2);
                assert.match(error.details.join("\n"), /Different type for users\.name/);
                assert.match(error.details.join("\n"), /idx_monitors_enabled/);
                return true;
            }
        );
    });

    test("command line shows the target but never the password", async () => {
        const run = (args, env = {}) => new Promise((resolve) => {
            execFile(
                process.execPath,
                [path.join(__dirname, "..", "scripts", "migrate.js"), ...args],
                {
                    env: {
                        ...process.env,
                        DB_HOST: database.config.host,
                        DB_PORT: String(database.config.port),
                        DB_NAME: database.config.database,
                        DB_USER: database.config.user,
                        DB_PASSWORD: database.config.password,
                        ...env
                    }
                },
                (error, stdout, stderr) =>
                    resolve({ code: error ? error.code : 0, output: stdout + stderr })
            );
        });

        const migrated = await run(["migrate"]);
        assert.equal(migrated.code, 0, migrated.output);
        assert.match(migrated.output, new RegExp(`database "${database.name}"`));

        const status = await run(["status"]);
        assert.equal(status.code, 0, status.output);
        assert.match(status.output, /applied\s+005_/);

        // A missing database fails on every server, whatever its login rules are.
        const failed = await run(["status"], {
            DB_NAME: "missing_test",
            DB_PASSWORD: "hunter2-wrong"
        });
        assert.equal(failed.code, 1);
        assert.doesNotMatch(failed.output, /hunter2/);

        assert.equal((await run(["drop"])).code, 1);
        assert.equal((await run(["migrate", "--force"])).code, 1);
    });
});
