const { Pool } = require("pg");

const pool = new Pool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,

    // Without limits, a slow or unreachable database blocks requests forever.
    connectionTimeoutMillis: 5000,
    statement_timeout: 30000,
    idle_in_transaction_session_timeout: 30000,
    // Covers a dead network, where the server cannot report its own timeout.
    query_timeout: 35000,
    keepAlive: true
});

// An idle connection was lost. The pool has already removed it and opens a new
// one when needed; without this handler Node would stop the process.
// Log text only: the error object contains the client and its password.
pool.on("error", (error) => {
    console.error(
        `Idle database connection lost (${error.code || "no code"}): ${error.message}`
    );
});

module.exports = pool;
