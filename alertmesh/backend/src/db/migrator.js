const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const { readSchema, compareSchemas } = require("./schema-inspector");

// Any constant works, as long as every runner uses the same one.
// PostgreSQL advisory locks are scoped to a single database.
const ADVISORY_LOCK_KEY = 727001;

const HISTORY_TABLE = "schema_migrations";
const FILE_PATTERN = /^(\d{3})_[A-Za-z0-9_-]+\.sql$/;

// The runner wraps every file in its own transaction. A COMMIT inside the file
// would end that transaction early and break the all-or-nothing guarantee.
const TRANSACTION_CONTROL =
    /^\s*(BEGIN|COMMIT|ROLLBACK|START\s+TRANSACTION)(\s+(WORK|TRANSACTION))?\s*;/im;

class MigrationError extends Error {
    constructor(message, details = []) {
        super(message);
        this.name = "MigrationError";
        this.details = details;
    }
}

// Git may check files out with CRLF on Windows and LF on Linux.
// Normalizing first gives both the same checksum.
function calculateChecksum(sql) {
    return crypto
        .createHash("sha256")
        .update(sql.replace(/\r\n?/g, "\n"), "utf8")
        .digest("hex");
}

function loadMigrations(directory) {
    const fileNames = fs
        .readdirSync(directory)
        .filter((fileName) => fileName.endsWith(".sql"))
        .sort();

    const seenVersions = new Map();

    return fileNames.map((fileName) => {
        const match = FILE_PATTERN.exec(fileName);

        if (!match) {
            throw new MigrationError(
                `Invalid migration file name: ${fileName}. Expected e.g. 006_add_column.sql`
            );
        }

        const version = match[1];

        if (seenVersions.has(version)) {
            throw new MigrationError(
                `Duplicate migration version ${version}: ${seenVersions.get(version)} and ${fileName}`
            );
        }

        seenVersions.set(version, fileName);

        const sql = fs.readFileSync(path.join(directory, fileName), "utf8");

        if (TRANSACTION_CONTROL.test(sql)) {
            throw new MigrationError(
                `${fileName} contains BEGIN/COMMIT/ROLLBACK. The runner manages transactions.`
            );
        }

        return { version, name: fileName, sql, checksum: calculateChecksum(sql) };
    });
}

async function historyTableExists(client) {
    const result = await client.query(
        `SELECT EXISTS (
            SELECT 1
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = current_schema()
              AND c.relname = $1
              AND c.relkind = 'r'
        ) AS found`,
        [HISTORY_TABLE]
    );

    return result.rows[0].found;
}

async function readHistory(client) {
    if (!(await historyTableExists(client))) return [];

    const result = await client.query(
        `SELECT version, name, checksum, baselined, applied_at
         FROM ${HISTORY_TABLE}
         ORDER BY version`
    );

    return result.rows;
}

async function countApplicationTables(client) {
    const result = await client.query(
        `SELECT COUNT(*)::int AS total
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = current_schema()
           AND c.relkind IN ('r', 'p')
           AND c.relname <> $1`,
        [HISTORY_TABLE]
    );

    return result.rows[0].total;
}

async function createHistoryTable(client) {
    await client.query(
        `CREATE TABLE IF NOT EXISTS ${HISTORY_TABLE} (
            version VARCHAR(20) PRIMARY KEY,
            name TEXT NOT NULL,
            checksum CHAR(64) NOT NULL,
            baselined BOOLEAN NOT NULL DEFAULT FALSE,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`
    );
}

async function recordMigration(client, migration, baselined) {
    await client.query(
        `INSERT INTO ${HISTORY_TABLE} (version, name, checksum, baselined)
         VALUES ($1, $2, $3, $4)`,
        [migration.version, migration.name, migration.checksum, baselined]
    );
}

// Compare what the database says was applied with the files on disk.
function findHistoryProblems(migrations, history) {
    const problems = [];
    const byVersion = new Map(migrations.map((item) => [item.version, item]));
    const applied = new Set(history.map((row) => row.version));
    const latestApplied = history.length
        ? history[history.length - 1].version
        : null;

    for (const row of history) {
        const migration = byVersion.get(row.version);

        if (!migration) {
            problems.push(`${row.name} was applied but its file is missing.`);
        } else if (migration.checksum !== row.checksum) {
            problems.push(
                `${migration.name} was changed after it was applied. Restore it and add a new migration instead.`
            );
        }
    }

    for (const migration of migrations) {
        if (
            latestApplied &&
            !applied.has(migration.version) &&
            migration.version < latestApplied
        ) {
            problems.push(
                `${migration.name} is older than the latest applied migration (${latestApplied}). Give it a higher number.`
            );
        }
    }

    return problems;
}

// Session-level lock: it outlives the individual migration transactions and
// PostgreSQL releases it automatically if this process dies.
async function withMigrationLock(client, callback, timeoutMs = 30000) {
    const deadline = Date.now() + timeoutMs;

    for (;;) {
        const result = await client.query(
            "SELECT pg_try_advisory_lock($1) AS locked",
            [ADVISORY_LOCK_KEY]
        );

        if (result.rows[0].locked) break;

        if (Date.now() >= deadline) {
            throw new MigrationError(
                "Another migration process is still running. Try again later."
            );
        }

        await new Promise((resolve) => setTimeout(resolve, 200));
    }

    try {
        return await callback();
    } finally {
        // If the connection is broken the lock is already gone, and an error
        // here must not hide the original one.
        await client
            .query("SELECT pg_advisory_unlock($1)", [ADVISORY_LOCK_KEY])
            .catch(() => {});
    }
}

async function inTransaction(client, callback) {
    await client.query("BEGIN");

    try {
        const result = await callback();
        await client.query("COMMIT");
        return result;
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
    }
}

// Never writes: the READ ONLY transaction makes PostgreSQL enforce that.
async function getStatus(client, directory) {
    const migrations = loadMigrations(directory);

    await client.query("BEGIN READ ONLY");

    try {
        const history = await readHistory(client);
        const tableCount = await countApplicationTables(client);
        const rows = new Map(history.map((row) => [row.version, row]));

        return {
            migrations: migrations.map((migration) => {
                const row = rows.get(migration.version);

                return {
                    name: migration.name,
                    state: !row
                        ? "pending"
                        : row.baselined
                            ? "baselined"
                            : "applied",
                    appliedAt: row ? row.applied_at : null
                };
            }),
            problems: findHistoryProblems(migrations, history),
            needsBaseline: history.length === 0 && tableCount > 0
        };
    } finally {
        await client.query("ROLLBACK").catch(() => {});
    }
}

async function migrate(client, directory, { onApplied = () => {} } = {}) {
    const migrations = loadMigrations(directory);

    return withMigrationLock(client, async () => {
        // Read inside the lock, so a second runner sees the first one's work.
        const history = await readHistory(client);

        if (history.length === 0 && (await countApplicationTables(client)) > 0) {
            throw new MigrationError(
                "This database already has tables but no migration history. " +
                "Run the baseline command first. Nothing was changed."
            );
        }

        const problems = findHistoryProblems(migrations, history);

        if (problems.length > 0) {
            throw new MigrationError(
                "Migration history does not match the files. Nothing was changed.",
                problems
            );
        }

        const applied = new Set(history.map((row) => row.version));
        const pending = migrations.filter((item) => !applied.has(item.version));

        for (const migration of pending) {
            try {
                await inTransaction(client, async () => {
                    // Fail quickly instead of queueing behind a busy table and
                    // blocking the running application.
                    await client.query("SET LOCAL lock_timeout = '10s'");
                    await createHistoryTable(client);
                    await client.query(migration.sql);
                    await recordMigration(client, migration, false);
                });
            } catch (error) {
                throw new MigrationError(
                    `${migration.name} failed and was rolled back: ${error.message}`
                );
            }

            onApplied(migration.name);
        }

        return pending.map((item) => item.name);
    });
}

// Records existing migrations as applied WITHOUT running them.
// Without confirmDatabase this is a dry run.
async function baseline(client, directory, expected, { confirmDatabase } = {}) {
    const migrations = loadMigrations(directory).filter(
        (item) => item.version <= expected.version
    );

    const changedFiles = Object.entries(expected.checksums)
        .filter(([name, checksum]) =>
            !migrations.some(
                (item) => item.name === name && item.checksum === checksum
            )
        )
        .map(([name]) => `${name} is missing or was edited.`);

    if (
        changedFiles.length > 0 ||
        migrations.length !== Object.keys(expected.checksums).length
    ) {
        throw new MigrationError(
            "The migration files do not match the ones this baseline was made for.",
            changedFiles
        );
    }

    return withMigrationLock(client, () =>
        inTransaction(client, async () => {
            const history = await readHistory(client);

            if (history.length > 0) {
                throw new MigrationError(
                    "This database already has migration history. Baseline is not needed."
                );
            }

            const { errors, warnings } = compareSchemas(
                expected.schema,
                await readSchema(client, [HISTORY_TABLE])
            );

            if (errors.length > 0) {
                throw new MigrationError(
                    "The database does not match migrations " +
                    `001-${expected.version}. Nothing was changed.`,
                    errors
                );
            }

            const names = migrations.map((item) => item.name);

            if (confirmDatabase === undefined) {
                return { recorded: false, names, warnings };
            }

            const { rows } = await client.query(
                "SELECT current_database() AS name"
            );

            if (rows[0].name !== confirmDatabase) {
                throw new MigrationError(
                    `Confirmation "${confirmDatabase}" does not match the connected database "${rows[0].name}". Nothing was changed.`
                );
            }

            await createHistoryTable(client);

            for (const migration of migrations) {
                await recordMigration(client, migration, true);
            }

            return { recorded: true, names, warnings };
        })
    );
}

module.exports = {
    MigrationError,
    HISTORY_TABLE,
    baseline,
    calculateChecksum,
    getStatus,
    loadMigrations,
    migrate
};
