
const pool = require("../config/db");
const { getMonitorById } = require("./monitor.service");

const getMonitorChecks = async (userId, monitorId, limit, offset) => {
    // Verify that this user can access the requested monitor.
    await getMonitorById(userId, monitorId);

    const result = await pool.query(
        `SELECT
            id,
            monitor_id,
            checked_at,
            success,
            status_code,
            response_time_ms,
            error_type,
            error_message
         FROM monitor_checks
         WHERE monitor_id = $1
         ORDER BY checked_at DESC, id DESC
         LIMIT $2 OFFSET $3`,
        [monitorId, limit, offset]
    );

    const countResult = await pool.query(
        `SELECT COUNT(*)::INTEGER AS total
         FROM monitor_checks
         WHERE monitor_id = $1`,
        [monitorId]
    );

    return {
        checks: result.rows,
        total: countResult.rows[0].total
    };
};

const getMonitorStats = async (userId, monitorId, period) => {
    await getMonitorById(userId, monitorId);

    const periodIntervals = {
        "24h": "24 hours",
        "7d": "7 days",
        "30d": "30 days"
    };

    const interval = Object.hasOwn(periodIntervals, period) && periodIntervals[period];

    if (!interval) {
        const error = new Error("Invalid period. Use 24h, 7d, or 30d.");
        error.statusCode = 400;
        throw error;
    }

    const result = await pool.query(
        `SELECT
            COUNT(*)::INTEGER AS total_checks,
            COUNT(*) FILTER (WHERE success = TRUE)::INTEGER AS successful_checks,
            COUNT(*) FILTER (WHERE success = FALSE)::INTEGER AS failed_checks,
            ROUND(
                100.0 * COUNT(*) FILTER (WHERE success = TRUE)
                / NULLIF(COUNT(*), 0),
                2
            ) AS uptime_percentage,
            ROUND(AVG(response_time_ms))::INTEGER AS average_response_time,
            MIN(response_time_ms)::INTEGER AS min_response_time,
            MAX(response_time_ms)::INTEGER AS max_response_time
         FROM monitor_checks
         WHERE monitor_id = $1
           AND checked_at >= NOW() - $2::INTERVAL`,
        [monitorId, interval]
    );

    const stats = result.rows[0];

    return {
        period,
        totalChecks: stats.total_checks,
        successfulChecks: stats.successful_checks,
        failedChecks: stats.failed_checks,
        uptimePercentage: stats.uptime_percentage === null
            ? null
            : Number(stats.uptime_percentage),
        averageResponseTime: stats.average_response_time,
        minResponseTime: stats.min_response_time,
        maxResponseTime: stats.max_response_time
    };
};

module.exports = {
    getMonitorChecks,
    getMonitorStats
};
