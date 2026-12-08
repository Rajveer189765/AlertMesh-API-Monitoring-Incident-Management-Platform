
const pool = require("../config/db");

async function saveMonitorCheck(monitorId, checkResult) {
    const {
        success,
        statusCode,
        responseTimeMs,
        errorType,
        errorMessage
    } = checkResult;

    const query = `
        INSERT INTO monitor_checks (
            monitor_id,
            success,
            status_code,
            response_time_ms,
            error_type,
            error_message
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *;
    `;

    const values = [
        monitorId,
        success,
        statusCode,
        responseTimeMs,
        errorType,
        errorMessage
    ];

    const result = await pool.query(query, values);

    return result.rows[0];
}

module.exports = { saveMonitorCheck };
