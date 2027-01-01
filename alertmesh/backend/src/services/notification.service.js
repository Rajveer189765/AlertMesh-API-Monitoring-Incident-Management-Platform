
const { withTransaction } = require("../db/transaction");
const { settlesWithin } = require("../utils/settles-within");
const { sendEmail } = require("./email.service");

// Must stay below the 30 seconds after which PostgreSQL ends an idle
// transaction (config/db.js), or a sent email could not be recorded.
const SEND_TIMEOUT_MS = 20000;

const DEFAULT_WINDOW_MINUTES = 60;
const MAX_WINDOW_MINUTES = 7 * 24 * 60;

let stopped = false;
let requested = false;
let current = null;

function getRecoveryWindowMinutes() {
    const value = process.env.EMAIL_RECOVERY_WINDOW_MINUTES || DEFAULT_WINDOW_MINUTES;
    const minutes = Number(value);

    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_WINDOW_MINUTES) {
        throw new Error(
            `EMAIL_RECOVERY_WINDOW_MINUTES must be a whole number from 1 to ${MAX_WINDOW_MINUTES}`
        );
    }

    return minutes;
}

async function sendWithTimeout(notification) {
    const sending = sendEmail({
        to: notification.email,
        subject: notification.title,
        text: `Hello ${notification.name},\n\n${notification.message}\n\n- AlertMesh`
    });

    if (!(await settlesWithin(sending, SEND_TIMEOUT_MS))) {
        throw new Error("The mail server did not answer in time");
    }

    await sending;
}

// Adds to an earlier reason instead of replacing it.
const markFailed = (client, id, reason) => client.query(
    `UPDATE notifications
     SET status = 'FAILED',
         error_message = CONCAT_WS('; ', NULLIF(error_message, ''), $2::text)
     WHERE id = $1`,
    [id, reason]
);

// Handles the oldest pending email. Returns false if there is none.
//
// The row stays locked while the email is sent, and other workers skip locked
// rows. If this process dies, PostgreSQL drops the lock and the email is still
// PENDING, so nothing can get stuck. Delivery is therefore at least once: after
// a crash between sending and saving, the email is sent a second time.
//
// now: only for tests; normally the clock of the database is used.
async function processNextEmail({ now = null } = {}) {
    const windowMinutes = getRecoveryWindowMinutes();

    return withTransaction(async (client) => {
        // All comparisons are between points in time (TIMESTAMPTZ), so they do
        // not depend on a time zone. A time slightly in the future is accepted,
        // because clocks can be corrected.
        const result = await client.query(
            `SELECT
                n.id,
                n.title,
                n.message,
                u.email,
                u.name,
                CASE
                    WHEN n.created_at IS NULL
                        OR NOT isfinite(n.created_at)
                        OR n.created_at > clock.now + INTERVAL '5 minutes'
                        THEN 'INVALID'
                    WHEN n.created_at <= clock.now - make_interval(mins => $1::int)
                        THEN 'EXPIRED'
                    ELSE 'READY'
                END AS state,
                CASE
                    WHEN isfinite(n.created_at)
                        THEN to_char(n.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                    ELSE COALESCE(n.created_at::text, 'missing')
                END AS created
             FROM notifications n
             JOIN users u ON u.id = n.user_id
             CROSS JOIN (SELECT COALESCE($2::timestamptz, clock_timestamp()) AS now) AS clock
             WHERE n.channel = 'EMAIL'
               AND n.status = 'PENDING'
             ORDER BY n.created_at NULLS FIRST, n.id
             LIMIT 1
             FOR UPDATE OF n SKIP LOCKED`,
            [windowMinutes, now]
        );

        const notification = result.rows[0];

        if (!notification) return false;

        // The shutdown began while the row was being read: leave it PENDING.
        if (stopped) return false;

        const { id, state, created } = notification;

        if (state !== "READY") {
            const reason = state === "EXPIRED"
                ? `Expired: not sent within ${windowMinutes} minutes (created ${created})`
                : `Invalid creation time: ${created}`;

            await markFailed(client, id, reason);
            console.error(`Email notification not sent (${id}): ${reason}`);
            return true;
        }

        try {
            await sendWithTimeout(notification);
        } catch (error) {
            await markFailed(client, id, error.message);
            console.error(`Email notification failed (${id}):`, error.message);
            return true;
        }

        await client.query(
            `UPDATE notifications
             SET status = 'SENT',
                 sent_at = clock_timestamp()
             WHERE id = $1`,
            [id]
        );
        console.log(`Email notification sent: ${id}`);

        return true;
    });
}

async function processAll() {
    try {
        while (requested && !stopped) {
            requested = false;
            while (!stopped && await processNextEmail());
        }
    } catch (error) {
        // The email stays PENDING and is found again by a later call.
        console.error("Notification processing error:", error);
    } finally {
        current = null;
    }
}

// Sends all pending emails in the background, one at a time per process, so
// that a slow mail server cannot use up the database connections.
function processPendingEmails() {
    requested = true;
    if (!stopped) current ??= processAll();
}

// Starts no further email. Resolves when the current one is finished.
function stopEmails() {
    stopped = true;
    return current ?? Promise.resolve();
}

module.exports = {
    getRecoveryWindowMinutes,
    processNextEmail,
    processPendingEmails,
    stopEmails
};
