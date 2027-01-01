
const pool = require("../config/db");
const { getMonitorById } = require("./monitor.service");

const getMonitorChart = async (userId, monitorId, period) => {
    // Only allow supported periods and fixed SQL bucket sizes.
    const periodConfig = {
        "24h": {
            interval: "24 hours",
            bucket: "hour"
        },
        "7d": {
            interval: "7 days",
            bucket: "hour"
        },
        "30d": {
            interval: "30 days",
            bucket: "day"
        }
    };

    const config = Object.hasOwn(periodConfig, period) && periodConfig[period];

    if (!config) {
        const error = new Error("Invalid period. Use 24h, 7d, or 30d.");
        error.statusCode = 400;
        throw error;
    }

    // Verify monitor ownership/project membership.
    await getMonitorById(userId, monitorId);

    const result = await pool.query(
        `SELECT
            date_trunc($2, checked_at) AS time_bucket,
            COUNT(*)::INTEGER AS total_checks,
            COUNT(*) FILTER (WHERE success = TRUE)::INTEGER AS successful_checks,
            COUNT(*) FILTER (WHERE success = FALSE)::INTEGER AS failed_checks,
            ROUND(AVG(response_time_ms))::INTEGER AS average_response_time
         FROM monitor_checks
         WHERE monitor_id = $1
           AND checked_at >= NOW() - $3::INTERVAL
         GROUP BY date_trunc($2, checked_at)
         ORDER BY time_bucket ASC`,
        [monitorId, config.bucket, config.interval]
    );

    return {
        period,
        bucket: config.bucket,
        data: result.rows.map((row) => ({
            timestamp: row.time_bucket,
            totalChecks: row.total_checks,
            successfulChecks: row.successful_checks,
            failedChecks: row.failed_checks,
            averageResponseTime: row.average_response_time
        }))
    };
};

module.exports = { getMonitorChart };
