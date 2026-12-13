
const express = require("express");

const { authenticateToken } = require("../middleware/auth.middleware");

const {
    create,
    getAll,
    getById,
    update,
    remove
} = require("../controllers/project.controller");

const router = express.Router();

router.use(authenticateToken);

router.post("/", create);
router.get("/", getAll);
router.get("/:projectId", getById);
router.patch("/:projectId", update);
router.delete("/:projectId", remove);

module.exports = router;
