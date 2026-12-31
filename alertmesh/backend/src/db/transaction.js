const pool = require("../config/db");

// Runs callback(client) in one transaction and returns its result. All queries
// of the transaction must use that client.
//
// It never retries. If COMMIT fails because the connection was lost, the
// changes may or may not be saved, so repeating them could apply them twice.
async function withTransaction(callback) {
    const client = await pool.connect();

    // Set when the connection can no longer be trusted. Passing it to
    // release() closes the connection instead of returning it to the pool.
    let connectionError;

    // The pool stops listening while a client is checked out, and an unhandled
    // "error" event stops the process. The running or next query also fails,
    // so the caller still finds out.
    const ignoreError = () => {};
    client.on("error", ignoreError);

    try {
        await client.query("BEGIN");

        const result = await callback(client);

        const commit = await client.query("COMMIT").catch((error) => {
            connectionError = error;
            throw error;
        });

        // PostgreSQL answers ROLLBACK, without an error, if a query failed
        // earlier and the callback ignored it.
        if (commit.command !== "COMMIT") {
            throw new Error(
                "Transaction was not committed because one of its queries failed"
            );
        }

        return result;
    } catch (error) {
        if (!connectionError) {
            // The short limit avoids waiting long for a dead connection.
            await client
                .query({ text: "ROLLBACK", query_timeout: 5000 })
                .catch((rollbackError) => {
                    connectionError = rollbackError;
                });
        }

        throw error;
    } finally {
        client.release(connectionError);
        client.removeListener("error", ignoreError);
    }
}

module.exports = { withTransaction };
