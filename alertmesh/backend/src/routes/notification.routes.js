
const express = require("express");

const { authenticateToken } = require("../middleware/auth.middleware");

const {
    getAll,
    getUnreadCount,
    markAsRead,
    markAllAsRead
} = require("../controllers/notification.controller");

const router = express.Router();

router.use(authenticateToken);

router.get("/unread-count", getUnreadCount);
router.get("/", getAll);
router.patch("/read-all", markAllAsRead);
router.patch("/:notificationId/read", markAsRead);

module.exports = router;
