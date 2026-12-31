
const express = require("express");

const { authenticateToken } = require("../middleware/auth.middleware");

const {
    create,
    getAll,
    getById,
    update,
    remove
} = require("../controllers/project.controller");

const {
    create: createService,
    getAllByProject
} = require("../controllers/service.controller");

const router = express.Router();

router.use(authenticateToken);

// Project routes
router.post("/", create);
router.get("/", getAll);

// Nested service routes
router.post("/:projectId/services", createService);
router.get("/:projectId/services", getAllByProject);

// Individual project routes
router.get("/:projectId", getById);
router.patch("/:projectId", update);
router.delete("/:projectId", remove);

module.exports = router;
