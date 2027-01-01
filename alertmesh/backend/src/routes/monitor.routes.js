const express = require("express");

const { authenticateToken } = require("../middleware/auth.middleware");
const { validateId } = require("../middleware/validate-id.middleware");

const {
    create,
    getAll,
    getById,
    update,
    remove
} = require("../controllers/monitor.controller");

const {
    getChecks,
    getStats
} = require("../controllers/monitor-history.controller");

const { getChart } = require("../controllers/monitor-chart.controller");

const router = express.Router();

router.use(authenticateToken);
router.param("monitorId", validateId("monitor"));

router.post("/", create);
router.get("/", getAll);

// Monitor history, statistics and chart
router.get("/:monitorId/checks", getChecks);
router.get("/:monitorId/stats", getStats);
router.get("/:monitorId/chart", getChart);

// Monitor CRUD
router.get("/:monitorId", getById);
router.patch("/:monitorId", update);
router.delete("/:monitorId", remove);

module.exports = router;
