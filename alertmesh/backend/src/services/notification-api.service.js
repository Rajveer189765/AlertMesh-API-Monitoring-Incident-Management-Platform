
const pool = require("../config/db");

// Without internal fields, such as the reason why an email failed.
const PUBLIC_COLUMNS = `
    id, project_id, incident_id, channel, title, message,
    status, read_at, sent_at, created_at
`;

async function getNotifications(userId, limit = 20, offset = 0) {
    const result = await pool.query(
        `SELECT ${PUBLIC_COLUMNS}
         FROM notifications
         WHERE user_id = $1
           AND channel = 'IN_APP'
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [userId, limit, offset]
    );

    const countResult = await pool.query(
        `SELECT COUNT(*)::int AS total
         FROM notifications
         WHERE user_id = $1
           AND channel = 'IN_APP'`,
        [userId]
    );

    return {
        notifications: result.rows,
        total: countResult.rows[0].total
    };
}

async function getUnreadNotificationCount(userId) {
    const result = await pool.query(
        `SELECT COUNT(*)::int AS unread_count
         FROM notifications
         WHERE user_id = $1
           AND channel = 'IN_APP'
           AND read_at IS NULL`,
        [userId]
    );

    return result.rows[0].unread_count;
}

async function markNotificationAsRead(userId, notificationId) {
    const result = await pool.query(
        `UPDATE notifications
         SET read_at = COALESCE(read_at, NOW())
         WHERE id = $1
           AND user_id = $2
           AND channel = 'IN_APP'
         RETURNING ${PUBLIC_COLUMNS}`,
        [notificationId, userId]
    );

    return result.rows[0] || null;
}

async function markAllNotificationsAsRead(userId) {
    const result = await pool.query(
        `UPDATE notifications
         SET read_at = NOW()
         WHERE user_id = $1
           AND channel = 'IN_APP'
           AND read_at IS NULL
         RETURNING id`,
        [userId]
    );

    return result.rowCount;
}

module.exports = {
    getNotifications,
    getUnreadNotificationCount,
    markNotificationAsRead,
    markAllNotificationsAsRead
};
