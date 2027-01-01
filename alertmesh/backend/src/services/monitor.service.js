const pool = require("../config/db");
const { assertCanManage } = require("../utils/project-role");
const { validateMonitorUrl } = require("../utils/url-validator");

// Everything the API returns about a monitor. The claim columns are internal:
// with a claim token, results could be saved in the name of a worker.
const PUBLIC_COLUMNS = [
    "id", "service_id", "name", "url", "method", "expected_status_code",
    "timeout_ms", "interval_seconds", "failure_threshold", "recovery_threshold",
    "enabled", "current_status", "consecutive_failures", "consecutive_successes",
    "last_checked_at", "created_at", "updated_at"
].map((column) => `m.${column}`).join(", ");

const monitorNotFound = () => {
    const error = new Error("Monitor not found");
    error.statusCode = 404;
    return error;
};

// Throws 404 for users outside the project and 403 for members.
const assertCanManageMonitor = async (userId, monitorId) => {
    const result = await pool.query(
        `SELECT
            CASE
                WHEN p.owner_id = $1 THEN 'OWNER'
                ELSE pm.role
            END AS user_role
         FROM monitors m
         JOIN services s ON s.id = m.service_id
         JOIN projects p ON p.id = s.project_id
         LEFT JOIN project_members pm
            ON pm.project_id = p.id
            AND pm.user_id = $1
         WHERE m.id = $2
           AND (p.owner_id = $1 OR pm.user_id = $1)`,
        [userId, monitorId]
    );

    if (result.rows.length === 0) throw monitorNotFound();

    assertCanManage(result.rows[0].user_role, "monitors");
};

const PRIVATE_URL_MESSAGE =
    "This URL points to a private or reserved address, which cannot be monitored";

const URL_MESSAGES = {
    INVALID_URL: "Enter a valid URL",
    UNSUPPORTED_PROTOCOL: "The URL must start with http:// or https://",
    URL_CONTAINS_CREDENTIALS: "The URL must not contain a username or password",
    BLOCKED_HOSTNAME: PRIVATE_URL_MESSAGE,
    BLOCKED_IP_ADDRESS: PRIVATE_URL_MESSAGE
};

// Gives early feedback only: DNS can change, so every check validates again.
// That is also why a host that does not resolve right now can be saved.
const assertUrlAllowed = async (url) => {
    const { valid, reason } = await validateMonitorUrl(url);

    if (valid || reason === "DNS_RESOLUTION_FAILED") return;

    const error = new Error("Invalid monitor data");
    error.statusCode = 400;
    error.errors = [{ field: "url", message: URL_MESSAGES[reason] }];
    throw error;
};

const createMonitor = async (userId, monitorData) => {
    const {
        serviceId,
        name,
        url,
        method,
        expectedStatusCode,
        timeoutMs,
        intervalSeconds,
        failureThreshold,
        recoveryThreshold
    } = monitorData;

    // Verify that the authenticated user owns or belongs to
    // the project containing this service.
    const accessResult = await pool.query(
        `SELECT s.id
         FROM services s
         JOIN projects p ON p.id = s.project_id
         LEFT JOIN project_members pm
             ON pm.project_id = p.id
            AND pm.user_id = $1
         WHERE s.id = $2
           AND (p.owner_id = $1 OR pm.user_id = $1)`,
        [userId, serviceId]
    );

    if (accessResult.rows.length === 0) {
        const error = new Error("Service not found or access denied");
        error.statusCode = 404;
        throw error;
    }

    await assertUrlAllowed(url);

    const result = await pool.query(
        `INSERT INTO monitors AS m (
            service_id,
            name,
            url,
            method,
            expected_status_code,
            timeout_ms,
            interval_seconds,
            failure_threshold,
            recovery_threshold
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING ${PUBLIC_COLUMNS}`,
        [
            serviceId,
            name,
            url,
            method,
            expectedStatusCode,
            timeoutMs,
            intervalSeconds,
            failureThreshold,
            recoveryThreshold
        ]
    );

    return result.rows[0];
};

const getMonitors = async (userId) => {
    const result = await pool.query(
        `SELECT ${PUBLIC_COLUMNS}
         FROM monitors m
         JOIN services s ON s.id = m.service_id
         JOIN projects p ON p.id = s.project_id
         WHERE p.owner_id = $1
            OR EXISTS (
                SELECT 1
                FROM project_members pm
                WHERE pm.project_id = p.id
                  AND pm.user_id = $1
            )
         ORDER BY m.created_at DESC`,
        [userId]
    );

    return result.rows;
};

const getMonitorById = async (userId, monitorId) => {
    const result = await pool.query(
        `SELECT ${PUBLIC_COLUMNS}
         FROM monitors m
         JOIN services s ON s.id = m.service_id
         JOIN projects p ON p.id = s.project_id
         WHERE m.id = $1
           AND (
               p.owner_id = $2
               OR EXISTS (
                   SELECT 1
                   FROM project_members pm
                   WHERE pm.project_id = p.id
                     AND pm.user_id = $2
               )
           )`,
        [monitorId, userId]
    );

    if (result.rows.length === 0) throw monitorNotFound();

    return result.rows[0];
};

const updateMonitor = async (userId, monitorId, monitorData) => {
    const {
        name,
        url,
        method,
        expectedStatusCode,
        timeoutMs,
        intervalSeconds,
        failureThreshold,
        recoveryThreshold,
        enabled
    } = monitorData;

    await assertCanManageMonitor(userId, monitorId);

    if (url !== undefined) await assertUrlAllowed(url);

    const result = await pool.query(
        `UPDATE monitors m
         SET
            name = COALESCE($1, name),
            url = COALESCE($2, url),
            method = COALESCE($3, method),
            expected_status_code = COALESCE($4, expected_status_code),
            timeout_ms = COALESCE($5, timeout_ms),
            interval_seconds = COALESCE($6, interval_seconds),
            failure_threshold = COALESCE($7, failure_threshold),
            recovery_threshold = COALESCE($8, recovery_threshold),
            enabled = COALESCE($9, enabled),
            updated_at = NOW()
         WHERE id = $10
         RETURNING ${PUBLIC_COLUMNS}`,
        [
            name ?? null,
            url ?? null,
            method ?? null,
            expectedStatusCode ?? null,
            timeoutMs ?? null,
            intervalSeconds ?? null,
            failureThreshold ?? null,
            recoveryThreshold ?? null,
            enabled ?? null,
            monitorId
        ]
    );

    // Deleted in the meantime.
    if (result.rows.length === 0) throw monitorNotFound();

    return result.rows[0];
};

const deleteMonitor = async (userId, monitorId) => {
    await assertCanManageMonitor(userId, monitorId);

    const result = await pool.query(
        `DELETE FROM monitors m
         WHERE m.id = $1
         RETURNING ${PUBLIC_COLUMNS}`,
        [monitorId]
    );

    if (result.rows.length === 0) throw monitorNotFound();

    return result.rows[0];
};

module.exports = {
    createMonitor,
    getMonitors,
    getMonitorById,
    updateMonitor,
    deleteMonitor
};