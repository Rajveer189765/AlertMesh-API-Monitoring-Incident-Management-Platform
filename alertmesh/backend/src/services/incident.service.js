
async function createIncident(client, monitor) {

    const existingIncident = await client.query(
        `SELECT id
         FROM incidents
         WHERE monitor_id = $1
         AND status IN ('OPEN', 'ACKNOWLEDGED', 'INVESTIGATING')
         LIMIT 1`,
        [monitor.id]
    );

    if (existingIncident.rows.length > 0) {
        return existingIncident.rows[0];
    }

    const projectResult = await client.query(
        `SELECT project_id
         FROM services
         WHERE id = $1`,
        [monitor.service_id]
    );

    if (projectResult.rows.length === 0) {
        throw new Error("Project not found for monitor");
    }

    const projectId = projectResult.rows[0].project_id;

    const incidentResult = await client.query(
        `INSERT INTO incidents (
            project_id,
            monitor_id,
            title,
            status
        )
        VALUES ($1, $2, $3, 'OPEN')
        RETURNING *`,
        [
            projectId,
            monitor.id,
            `${monitor.name} is DOWN`
        ]
    );

    const incident = incidentResult.rows[0];

    await client.query(
        `INSERT INTO incident_events (
            incident_id,
            event_type,
            message
        )
        VALUES ($1, 'CREATED', $2)`,
        [
            incident.id,
            `Monitor "${monitor.name}" reached its failure threshold.`
        ]
    );

    return incident;
}


async function resolveIncident(client, monitorId, monitorName) {
    const incidentResult = await client.query(
        `SELECT *
         FROM incidents
         WHERE monitor_id = $1
         AND status IN ('OPEN', 'ACKNOWLEDGED', 'INVESTIGATING')
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [monitorId]
    );

    if (incidentResult.rows.length === 0) {
        return null;
    }

    const incident = incidentResult.rows[0];

    await client.query(
        `UPDATE incidents
         SET
            status = 'RESOLVED',
            resolved_at = NOW(),
            updated_at = NOW()
         WHERE id = $1`,
        [incident.id]
    );

    await client.query(
        `INSERT INTO incident_events (
            incident_id,
            event_type,
            message
        )
        VALUES ($1, 'RESOLVED', $2)`,
        [
            incident.id,
            `Monitor "${monitorName}" has recovered.`
        ]
    );

    return incident.id;
}


module.exports = {
    createIncident,
    resolveIncident
};
