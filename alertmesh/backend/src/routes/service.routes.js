
const express = require("express");

const { authenticateToken } = require("../middleware/auth.middleware");

const {
    getById,
    update,
    remove
} = require("../controllers/service.controller");

const router = express.Router();

router.use(authenticateToken);

router.get("/:serviceId", getById);
router.patch("/:serviceId", update);
router.delete("/:serviceId", remove);

module.exports = router;
