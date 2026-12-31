
const pool = require("../config/db");
const { withTransaction } = require("../db/transaction");

const getIncidents = async (userId) => {
    const result = await pool.query(
        `SELECT i.*
         FROM incidents i
         WHERE EXISTS (
             SELECT 1
             FROM projects p
             LEFT JOIN project_members pm
                 ON pm.project_id = p.id
                AND pm.user_id = $1
             WHERE p.id = i.project_id
               AND (p.owner_id = $1 OR pm.user_id = $1)
         )
         ORDER BY i.created_at DESC`,
        [userId]
    );

    return result.rows;
};

const getIncidentById = async (userId, incidentId) => {
    const incidentResult = await pool.query(
        `SELECT
        i.*,
        p.name AS project_name,
        m.name AS monitor_name,
        m.url AS monitor_url
     FROM incidents i
     LEFT JOIN projects p ON p.id = i.project_id
     LEFT JOIN monitors m ON m.id = i.monitor_id
     WHERE i.id = $1
       AND EXISTS (
           SELECT 1
           FROM projects access_project
           LEFT JOIN project_members pm
               ON pm.project_id = access_project.id
              AND pm.user_id = $2
           WHERE access_project.id = i.project_id
             AND (
                 access_project.owner_id = $2
                 OR pm.user_id = $2
             )
       )`,
        [incidentId, userId]
    );

    if (incidentResult.rows.length === 0) {
        const error = new Error("Incident not found");
        error.statusCode = 404;
        throw error;
    }

    const eventsResult = await pool.query(
        `SELECT
            ie.*,
            u.name AS actor_name
         FROM incident_events ie
         LEFT JOIN users u ON u.id = ie.actor_user_id
         WHERE ie.incident_id = $1
         ORDER BY ie.created_at ASC`,
        [incidentId]
    );

    return {
        ...incidentResult.rows[0],
        events: eventsResult.rows
    };
};

const acknowledgeIncident = async (userId, incidentId) => {
    return withTransaction(async (client) => {
        const incidentResult = await client.query(
            `SELECT i.*
             FROM incidents i
             WHERE i.id = $1
               AND EXISTS (
                   SELECT 1
                   FROM projects p
                   LEFT JOIN project_members pm
                       ON pm.project_id = p.id
                      AND pm.user_id = $2
                   WHERE p.id = i.project_id
                     AND (p.owner_id = $2 OR pm.user_id = $2)
               )
             FOR UPDATE`,
            [incidentId, userId]
        );

        if (incidentResult.rows.length === 0) {
            const error = new Error("Incident not found");
            error.statusCode = 404;
            throw error;
        }

        const incident = incidentResult.rows[0];

        if (incident.status !== "OPEN") {
            const error = new Error(
                "Only open incidents can be acknowledged"
            );
            error.statusCode = 409;
            throw error;
        }

        const updateResult = await client.query(
            `UPDATE incidents
             SET
                status = 'ACKNOWLEDGED',
                acknowledged_at = NOW(),
                updated_at = NOW()
             WHERE id = $1
             RETURNING *`,
            [incidentId]
        );

        await client.query(
            `INSERT INTO incident_events (
                incident_id,
                actor_user_id,
                event_type,
                message,
                created_at
             )
             VALUES ($1, $2, 'ACKNOWLEDGED', $3, clock_timestamp())`,
            [
                incidentId,
                userId,
                "Incident acknowledged."
            ]
        );

        return updateResult.rows[0];
    });
};

const resolveIncidentManually = async (userId, incidentId) => {
    return withTransaction(async (client) => {
        // Same order as the worker: first the monitor, then its incident.
        // Otherwise each could wait forever for what the other one holds.
        const monitorResult = await client.query(
            `SELECT m.id
             FROM monitors m
             JOIN incidents i ON i.monitor_id = m.id
             WHERE i.id = $1
               AND EXISTS (
                   SELECT 1
                   FROM projects p
                   LEFT JOIN project_members pm
                       ON pm.project_id = p.id
                      AND pm.user_id = $2
                   WHERE p.id = i.project_id
                     AND (p.owner_id = $2 OR pm.user_id = $2)
               )
             FOR UPDATE OF m`,
            [incidentId, userId]
        );

        if (monitorResult.rows.length === 0) {
            const error = new Error("Incident not found");
            error.statusCode = 404;
            throw error;
        }

        // Still there: deleting it requires the monitor, which is now locked.
        const incidentResult = await client.query(
            "SELECT * FROM incidents WHERE id = $1 FOR UPDATE",
            [incidentId]
        );

        const incident = incidentResult.rows[0];

        if (!["OPEN", "ACKNOWLEDGED", "INVESTIGATING"].includes(incident.status)) {
            const error = new Error("Incident is already resolved");
            error.statusCode = 409;
            throw error;
        }

        const updateResult = await client.query(
            `UPDATE incidents
             SET
                status = 'RESOLVED',
                resolved_at = NOW(),
                resolved_by_user_id = $2,
                updated_at = NOW()
             WHERE id = $1
             RETURNING *`,
            [incidentId, userId]
        );

        // If the outage continues, the incident is reopened, but only after
        // another full failure threshold.
        await client.query(
            `UPDATE monitors
             SET consecutive_failures = 0,
                 updated_at = NOW()
             WHERE id = $1`,
            [incident.monitor_id]
        );

        await client.query(
            `INSERT INTO incident_events (
                incident_id,
                actor_user_id,
                event_type,
                message,
                created_at
             )
             VALUES ($1, $2, 'RESOLVED', $3, clock_timestamp())`,
            [
                incidentId,
                userId,
                "Incident manually resolved."
            ]
        );

        return updateResult.rows[0];
    });
};

module.exports = {
    getIncidents,
    getIncidentById,
    acknowledgeIncident,
    resolveIncidentManually
};
