
const express = require("express");

const { authenticateToken } = require("../middleware/auth.middleware");

const {
    getAll,
    getById,
    acknowledge,
    resolve
} = require("../controllers/incident.controller");

const router = express.Router();

router.use(authenticateToken);

router.get("/", getAll);
router.get("/:incidentId", getById);
router.patch("/:incidentId/acknowledge", acknowledge);
router.patch("/:incidentId/resolve", resolve);

module.exports = router;
