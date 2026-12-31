// Usage (from the backend folder):
//   npm run migrate:status
//   npm run migrate:baseline                          (dry run)
//   npm run migrate:baseline -- --confirm <database>  (records history)
//   npm run migrate

const path = require("node:path");

// Variables that are already set win over the .env file.
require("dotenv").config({
    path: path.join(__dirname, "..", ".env"),
    quiet: true
});

const { Client } = require("pg");

const {
    MigrationError,
    baseline,
    getStatus,
    migrate
} = require("../src/db/migrator");
const expectedBaseline = require("../src/db/baseline-001-005.json");

const MIGRATIONS_DIRECTORY = path.join(
    __dirname, "..", "..", "database", "migrations"
);

const REQUIRED_VARIABLES = [
    "DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD"
];

function parseArguments([command, ...rest]) {
    if (!["status", "baseline", "migrate"].includes(command)) {
        throw new MigrationError(
            "Usage: node scripts/migrate.js <status|baseline|migrate> [--confirm <database>]"
        );
    }

    if (rest.length === 0) return { command };

    if (command === "baseline" && rest.length === 2 && rest[0] === "--confirm") {
        return { command, confirmDatabase: rest[1] };
    }

    throw new MigrationError(`Unexpected arguments: ${rest.join(" ")}`);
}

// Without this check pg would silently fall back to its own defaults and could
// connect to a different database than intended.
function getConnectionConfig() {
    const missing = REQUIRED_VARIABLES.filter((name) => !process.env[name]);

    if (missing.length > 0) {
        throw new MigrationError(
            `Missing environment variables: ${missing.join(", ")}`
        );
    }

    return {
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT),
        database: process.env.DB_NAME,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        connectionTimeoutMillis: 10000,
        application_name: "alertmesh-migrate"
    };
}

function printList(title, items) {
    if (items.length === 0) return;

    console.log(title);
    items.forEach((item) => console.log(`  - ${item}`));
}

async function runStatus(client) {
    const status = await getStatus(client, MIGRATIONS_DIRECTORY);

    status.migrations.forEach((item) => {
        const date = item.appliedAt ? ` (${item.appliedAt.toISOString()})` : "";
        console.log(`  ${item.state.padEnd(10)} ${item.name}${date}`);
    });

    if (status.needsBaseline) {
        console.log("\nTables exist but there is no history. Run migrate:baseline first.");
    }

    printList("\nProblems:", status.problems);

    if (status.problems.length > 0) process.exitCode = 1;
}

async function runBaseline(client, confirmDatabase) {
    const result = await baseline(
        client,
        MIGRATIONS_DIRECTORY,
        expectedBaseline,
        { confirmDatabase }
    );

    console.log("The structure matches migrations 001-005.");
    printList("Extra objects (not a problem, listed for review):", result.warnings);

    if (result.recorded) {
        printList("Recorded without running:", result.names);
    } else {
        printList("Dry run, nothing was written. Would record:", result.names);
        console.log("To record them, add: -- --confirm <database name>");
    }
}

async function runMigrate(client) {
    const applied = await migrate(client, MIGRATIONS_DIRECTORY, {
        onApplied: (name) => console.log(`  applied    ${name}`)
    });

    console.log(
        applied.length === 0
            ? "Nothing to apply."
            : `Applied ${applied.length} migration(s).`
    );
}

async function main() {
    const { command, confirmDatabase } = parseArguments(process.argv.slice(2));
    const config = getConnectionConfig();

    // Always show the target. Never print the user name or password.
    console.log(
        `${command}: database "${config.database}" on ${config.host}:${config.port}`
    );

    const client = new Client(config);

    // A lost connection already rejects the running query.
    client.on("error", () => {});

    try {
        await client.connect();

        if (command === "status") await runStatus(client);
        if (command === "baseline") await runBaseline(client, confirmDatabase);
        if (command === "migrate") await runMigrate(client);
    } finally {
        await client.end().catch(() => {});
    }
}

main().catch((error) => {
    console.error(`\nError: ${error.message || error.code || error}`);

    if (error instanceof MigrationError) {
        error.details.forEach((detail) => console.error(`  - ${detail}`));
    }

    process.exitCode = 1;
});
