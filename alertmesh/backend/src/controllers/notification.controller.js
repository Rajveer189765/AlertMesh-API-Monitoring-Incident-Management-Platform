
const { z } = require("zod");

const {
    getNotifications,
    getUnreadNotificationCount,
    markNotificationAsRead,
    markAllNotificationsAsRead
} = require("../services/notification-api.service");

const notificationIdSchema = z.string().uuid();

const getAll = async (req, res) => {
    const querySchema = z.object({
        limit: z.coerce.number().int().min(1).max(100).default(20),
        offset: z.coerce.number().int().min(0).default(0)
    });

    const validation = querySchema.safeParse(req.query);

    if (!validation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid pagination parameters"
        });
    }

    try {
        const { limit, offset } = validation.data;

        const result = await getNotifications(
            req.user.id,
            limit,
            offset
        );

        return res.status(200).json({
            success: true,
            count: result.notifications.length,
            total: result.total,
            pagination: {
                limit,
                offset,
                hasMore: offset + result.notifications.length < result.total
            },
            notifications: result.notifications
        });
    } catch (error) {
        console.error("Get notifications error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};

const getUnreadCount = async (req, res) => {
    try {
        const unreadCount = await getUnreadNotificationCount(req.user.id);

        return res.status(200).json({
            success: true,
            unreadCount
        });
    } catch (error) {
        console.error("Get unread notification count error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};

const markAsRead = async (req, res) => {
    const validation = notificationIdSchema.safeParse(
        req.params.notificationId
    );

    if (!validation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid notification ID"
        });
    }

    try {
        const notification = await markNotificationAsRead(
            req.user.id,
            req.params.notificationId
        );

        if (!notification) {
            return res.status(404).json({
                success: false,
                message: "Notification not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Notification marked as read",
            notification
        });
    } catch (error) {
        console.error("Mark notification as read error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};

const markAllAsRead = async (req, res) => {
    try {
        const updatedCount = await markAllNotificationsAsRead(req.user.id);

        return res.status(200).json({
            success: true,
            message: "All notifications marked as read",
            updatedCount
        });
    } catch (error) {
        console.error("Mark all notifications as read error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};

module.exports = {
    getAll,
    getUnreadCount,
    markAsRead,
    markAllAsRead
};
