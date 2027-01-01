const dns = require("node:dns/promises");
const jwt = require("jsonwebtoken");

const { createTestDatabase } = require("./database");

// Starts the real Express app on a random port with its own database.
// src/config/db.js reads its settings when it is first required, so the
// environment must be prepared before anything in src/ is loaded.
async function startTestApp() {
    const database = await createTestDatabase();
    const { config } = database;

    Object.assign(process.env, {
        NODE_ENV: "test",
        JWT_SECRET: "test-only-secret",
        DB_HOST: config.host,
        DB_PORT: String(config.port),
        DB_NAME: config.database,
        DB_USER: config.user,
        DB_PASSWORD: config.password
    });

    // Without SMTP settings the email service fails before opening a
    // connection, so no test can ever send a real email.
    for (const name of Object.keys(process.env)) {
        if (name.startsWith("SMTP_")) delete process.env[name];
    }

    // Saving a monitor looks up its host. Tests never ask a real DNS server.
    dns.lookup = async () => [{ address: "8.8.8.8", family: 4 }];

    const pool = require("../../src/config/db");
    const app = require("../../src/app");

    const server = await new Promise((resolve) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

    const request = async (method, path, { body, token, cookie } = {}) => {
        const response = await fetch(`${baseUrl}${path}`, {
            method,
            headers: {
                ...(body ? { "Content-Type": "application/json" } : {}),
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
                ...(cookie ? { Cookie: cookie } : {})
            },
            body: body ? JSON.stringify(body) : undefined
        });

        return {
            status: response.status,
            body: await response.json(),
            setCookie: response.headers.getSetCookie()[0] || ""
        };
    };

    const stop = async () => {
        await require("../../src/services/notification.service").stopEmails();

        await new Promise((resolve) => {
            server.close(resolve);
            server.closeAllConnections();
        });
        await pool.end();
        await database.drop();
    };

    return { baseUrl, pool, request, stop };
}

// Inserted directly: the register endpoint allows only 5 requests per hour.
async function createUser(pool, name) {
    const result = await pool.query(
        `INSERT INTO users (name, email, password_hash)
         VALUES ($1, $2, 'not-a-real-hash')
         RETURNING id`,
        [name, `${name}@example.com`]
    );

    const { id } = result.rows[0];

    return {
        id,
        token: jwt.sign({ userId: id }, process.env.JWT_SECRET, {
            expiresIn: "15m"
        })
    };
}

async function createMonitor(pool, ownerId, overrides = {}) {
    const project = await pool.query(
        `INSERT INTO projects (name, slug, owner_id)
         VALUES ('Project', 'project-' || gen_random_uuid(), $1)
         RETURNING id`,
        [ownerId]
    );

    const service = await pool.query(
        `INSERT INTO services (project_id, name)
         VALUES ($1, 'Service')
         RETURNING id`,
        [project.rows[0].id]
    );

    const monitor = await pool.query(
        `INSERT INTO monitors (service_id, name, url, failure_threshold, recovery_threshold)
         VALUES ($1, 'Monitor', $2, $3, $4)
         RETURNING *`,
        [
            service.rows[0].id,
            overrides.url || "https://example.com/health",
            overrides.failureThreshold || 3,
            overrides.recoveryThreshold || 2
        ]
    );

    return {
        ...monitor.rows[0],
        project_id: project.rows[0].id
    };
}

// Claims the monitor and saves a result, like a worker, but without a request.
async function saveResult(pool, monitorId, success) {
    const { saveCheckResult } = require("../../src/services/monitoring.service");

    const claimed = await pool.query(
        `UPDATE monitors
         SET claim_token = gen_random_uuid(),
             claim_expires_at = NOW() + INTERVAL '2 minutes'
         WHERE id = $1
         RETURNING *`,
        [monitorId]
    );

    return saveCheckResult(claimed.rows[0], {
        success,
        statusCode: success ? 200 : 503,
        responseTimeMs: 1,
        errorType: null,
        errorMessage: null
    });
}

module.exports = { startTestApp, createUser, createMonitor, saveResult };
