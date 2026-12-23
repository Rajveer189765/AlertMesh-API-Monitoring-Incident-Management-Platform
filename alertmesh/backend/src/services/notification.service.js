
const pool = require("../config/db");
const { sendEmail } = require("./email.service");

const processNotification = async (notificationId) => {
    const result = await pool.query(
        `SELECT
            n.id,
            n.title,
            n.message,
            n.status,
            u.email,
            u.name
         FROM notifications n
         JOIN users u ON u.id = n.user_id
         WHERE n.id = $1
           AND n.channel = 'EMAIL'
           AND n.status = 'PENDING'`,
        [notificationId]
    );

    if (result.rows.length === 0) return;

    const notification = result.rows[0];

    try {
        await sendEmail({
            to: notification.email,
            subject: notification.title,
            text: `Hello ${notification.name},\n\n${notification.message}\n\n- AlertMesh`
        });

        await pool.query(
            `UPDATE notifications
             SET status = 'SENT',
                 sent_at = NOW(),
                 error_message = NULL
             WHERE id = $1`,
            [notificationId]
        );

        console.log(`Email notification sent: ${notificationId}`);
    } catch (error) {
        await pool.query(
            `UPDATE notifications
             SET status = 'FAILED',
                 error_message = $2
             WHERE id = $1`,
            [notificationId, error.message]
        );

        console.error(
            `Email notification failed (${notificationId}):`,
            error.message
        );
    }
};

const processNotifications = async (notificationIds = []) => {
    for (const notificationId of notificationIds) {
        await processNotification(notificationId);
    }
};

module.exports = {
    processNotification,
    processNotifications
};
