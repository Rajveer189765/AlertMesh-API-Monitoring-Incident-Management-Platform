const crypto = require("node:crypto");
const path = require("node:path");
const { Client } = require("pg");

const { migrate } = require("../../src/db/migrator");

const MIGRATIONS_DIRECTORY = path.join(
    __dirname, "..", "..", "..", "database", "migrations"
);

// The postgres-test service in docker-compose.yml. Not a secret.
const DEFAULT_URL =
    "postgres://alertmesh_test:alertmesh_test@127.0.0.1:5434/alertmesh_test";

const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

// Safety check: tests create and drop databases, so they must never be able
// to point at a real one.
function parseTestUrl(value) {
    const url = new URL(value);
    const database = url.pathname.slice(1);

    if (!/^[a-z0-9_]+_test$/.test(database)) {
        throw new Error(
            `Refusing to run tests: database "${database}" does not end in "_test".`
        );
    }

    if (!LOCAL_HOSTS.includes(url.hostname)) {
        throw new Error(
            `Refusing to run tests: "${url.hostname}" is not a local host.`
        );
    }

    return {
        host: url.hostname,
        port: Number(url.port || 5432),
        database,
        user: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password)
    };
}

const adminConfig = parseTestUrl(process.env.TEST_DATABASE_URL || DEFAULT_URL);

async function runAsAdmin(sql) {
    const client = new Client(adminConfig);
    await client.connect();

    try {
        await client.query(sql);
    } finally {
        await client.end();
    }
}

// Every caller gets its own empty database, so test files can run in parallel.
async function createTestDatabase({ migrated = true } = {}) {
    const name = `alertmesh_${crypto.randomBytes(6).toString("hex")}_test`;
    const config = { ...adminConfig, database: name };

    await runAsAdmin(`CREATE DATABASE ${name}`);

    const drop = () => runAsAdmin(`DROP DATABASE ${name} WITH (FORCE)`);

    if (migrated) {
        const client = new Client(config);

        try {
            await client.connect();
            await migrate(client, MIGRATIONS_DIRECTORY);
        } catch (error) {
            await client.end().catch(() => {});
            await drop();
            throw error;
        }

        await client.end();
    }

    return { name, config, drop };
}

module.exports = { MIGRATIONS_DIRECTORY, createTestDatabase, parseTestUrl };
