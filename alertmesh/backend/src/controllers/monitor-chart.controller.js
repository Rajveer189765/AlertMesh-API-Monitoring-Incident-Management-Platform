
const { getMonitorChart } = require("../services/monitor-chart.service");

const getChart = async (req, res) => {
    const period = req.query.period || "24h";

    try {
        const chart = await getMonitorChart(
            req.user.id,
            req.params.monitorId,
            period
        );

        return res.status(200).json({
            success: true,
            chart
        });
    } catch (error) {
        if (error.statusCode === 400 || error.statusCode === 404) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        console.error("Get monitor chart error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};

module.exports = { getChart };
