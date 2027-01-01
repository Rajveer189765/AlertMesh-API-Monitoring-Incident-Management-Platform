const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, describe, test } = require("node:test");
const { Client } = require("pg");

const { migrate } = require("../src/db/migrator");
const { createTestDatabase, MIGRATIONS_DIRECTORY } = require("./helpers/database");

describe("migrations 007 and 008 on a database with users", () => {
    let database;
    let client;
    let folder;

    before(async () => {
        database = await createTestDatabase({ migrated: false });
        client = new Client(database.config);
        await client.connect();

        folder = fs.mkdtempSync(path.join(os.tmpdir(), "alertmesh-007-"));
        for (const file of fs.readdirSync(MIGRATIONS_DIRECTORY)) {
            if (file < "007") fs.copyFileSync(path.join(MIGRATIONS_DIRECTORY, file), path.join(folder, file));
        }
        await migrate(client, folder);
    });

    after(async () => {
        fs.rmSync(folder, { recursive: true });
        await client.end();
        await database.drop();
    });

    test("existing accounts may use long passwords, new ones may not", async () => {
        const add = (name) => client.query(
            "INSERT INTO users (name, email, password_hash) VALUES ($1, $1, 'hash') RETURNING *",
            [name]
        );
        const { rows: [user] } = await add("before");
        const { rows: [session] } = await client.query(
            `INSERT INTO auth_sessions (user_id, refresh_token_hash, expires_at)
             VALUES ($1, 'hash', NOW()) RETURNING *`,
            [user.id]
        );

        await migrate(client, MIGRATIONS_DIRECTORY);
        await add("after");

        const users = await client.query("SELECT * FROM users ORDER BY created_at");
        assert.deepEqual(
            users.rows.map((row) => [row.name, row.allows_long_password]),
            [["before", true], ["after", false]]
        );
        assert.deepEqual(users.rows[0], { ...user, allows_long_password: true });

        const sessions = await client.query("SELECT * FROM auth_sessions");
        assert.deepEqual(sessions.rows, [{ ...session, replaced_by: null }]);
    });
});
