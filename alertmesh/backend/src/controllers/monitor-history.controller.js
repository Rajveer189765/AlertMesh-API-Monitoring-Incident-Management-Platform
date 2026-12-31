
const {
    getMonitorChecks,
    getMonitorStats
} = require("../services/monitor-history.service");

const getChecks = async (req, res) => {
    const limit = Number.parseInt(req.query.limit ?? "20", 10);
    const offset = Number.parseInt(req.query.offset ?? "0", 10);

    if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 100 ||
        !Number.isInteger(offset) ||
        offset < 0
    ) {
        return res.status(400).json({
            success: false,
            message: "Limit must be 1-100 and offset must be 0 or greater."
        });
    }

    try {
        const result = await getMonitorChecks(
            req.user.id,
            req.params.monitorId,
            limit,
            offset
        );

        return res.status(200).json({
            success: true,
            ...result,
            pagination: {
                limit,
                offset,
                total: result.total,
                hasMore: offset + result.checks.length < result.total
            }
        });
    } catch (error) {
        if (error.statusCode === 404) {
            return res.status(404).json({
                success: false,
                message: error.message
            });
        }

        console.error("Get monitor checks error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};

const getStats = async (req, res) => {
    const period = req.query.period || "24h";

    try {
        const stats = await getMonitorStats(
            req.user.id,
            req.params.monitorId,
            period
        );

        return res.status(200).json({
            success: true,
            stats
        });
    } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 400) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        console.error("Get monitor stats error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};

module.exports = {
    getChecks,
    getStats
};
