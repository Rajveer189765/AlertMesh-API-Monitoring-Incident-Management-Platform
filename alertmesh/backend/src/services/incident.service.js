
const createNotifications = async (
    client,
    projectId,
    incidentId,
    title,
    message,
    channel,
    status
) => {
    const result = await client.query(
        `WITH recipients AS (
        SELECT owner_id AS user_id
        FROM projects
        WHERE id = $1

        UNION

        SELECT user_id
        FROM project_members
        WHERE project_id = $1
    )
    INSERT INTO notifications (
        project_id,
        user_id,
        incident_id,
        channel,
        title,
        message,
        status,
        sent_at
    )
    SELECT
        $1,
        recipients.user_id,
        $2,
        $5::varchar,
        $3,
        $4,
        $6::varchar,
        CASE
            WHEN $6::varchar = 'SENT' THEN NOW()
            ELSE NULL
        END
    FROM recipients
    JOIN users ON users.id = recipients.user_id
    RETURNING id`,
        [projectId, incidentId, title, message, channel, status]
    );

    console.log(
        `[NOTIFICATION] Created ${result.rows.length} ${channel} notification(s) for incident ${incidentId}`
    );

    return result.rows.map((row) => row.id);
};

// Events use clock_timestamp(). NOW() is the start of the transaction, so an
// event that waited for a lock would appear before what it waited for.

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
        return {
            incident: existingIncident.rows[0],
            notificationIds: []
        };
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
        [projectId, monitor.id, `${monitor.name} is DOWN`]
    );

    const incident = incidentResult.rows[0];

    const eventMessage =
        `Monitor "${monitor.name}" reached its failure threshold.`;

    await client.query(
        `INSERT INTO incident_events (
            incident_id,
            event_type,
            message,
            created_at
         )
         VALUES ($1, 'CREATED', $2, clock_timestamp())`,
        [incident.id, eventMessage]
    );

    const notificationTitle =
        `AlertMesh: ${monitor.name} is DOWN`;

    const notificationMessage =
        `Your monitor "${monitor.name}" is DOWN.\n\n` +
        `URL: ${monitor.url}\n` +
        `Incident ID: ${incident.id}\n\n` +
        `Please investigate this incident.`;

    // Email notifications remain pending until the email processor sends them.
    const emailNotificationIds = await createNotifications(
        client,
        projectId,
        incident.id,
        notificationTitle,
        notificationMessage,
        "EMAIL",
        "PENDING"
    );

    // In-app notifications are immediately available in the dashboard.
    await createNotifications(
        client,
        projectId,
        incident.id,
        notificationTitle,
        notificationMessage,
        "IN_APP",
        "SENT"
    );

    return {
        incident,
        notificationIds: emailNotificationIds
    };
}

// Called when a monitor that is still DOWN reached its failure threshold again.
// That matters only after a manual resolve: the outage was not over, so its
// incident is reopened. Expects the monitor to be locked by the caller.
async function reopenIncident(client, monitor) {
    // An active incident comes first. Otherwise the latest one belongs to this
    // outage, because the monitor has been DOWN since it was created.
    const latestIncident = await client.query(
        `SELECT id, project_id, status
         FROM incidents
         WHERE monitor_id = $1
         ORDER BY (status <> 'RESOLVED') DESC, created_at DESC, id DESC
         LIMIT 1
         FOR UPDATE`,
        [monitor.id]
    );

    const incident = latestIncident.rows[0];

    if (!incident) return createIncident(client, monitor);

    if (incident.status !== "RESOLVED") {
        return { incident, notificationIds: [] };
    }

    // The earlier acknowledgement and resolution stay in the timeline.
    const reopened = await client.query(
        `UPDATE incidents
         SET status = 'OPEN',
             acknowledged_at = NULL,
             resolved_at = NULL,
             resolved_by_user_id = NULL,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [incident.id]
    );

    await client.query(
        `INSERT INTO incident_events (
            incident_id,
            event_type,
            message,
            created_at
         )
         VALUES ($1, 'REOPENED', $2, clock_timestamp())`,
        [
            incident.id,
            `Monitor "${monitor.name}" is still failing and reached its failure threshold again.`
        ]
    );

    const notificationTitle =
        `AlertMesh: ${monitor.name} is still DOWN`;

    const notificationMessage =
        `Your monitor "${monitor.name}" is still DOWN, so its incident was reopened.\n\n` +
        `URL: ${monitor.url}\n` +
        `Incident ID: ${incident.id}\n\n` +
        `Please investigate this incident.`;

    const emailNotificationIds = await createNotifications(
        client,
        incident.project_id,
        incident.id,
        notificationTitle,
        notificationMessage,
        "EMAIL",
        "PENDING"
    );

    await createNotifications(
        client,
        incident.project_id,
        incident.id,
        notificationTitle,
        notificationMessage,
        "IN_APP",
        "SENT"
    );

    return {
        incident: reopened.rows[0],
        notificationIds: emailNotificationIds
    };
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
        return {
            incidentId: null,
            notificationIds: []
        };
    }

    const incident = incidentResult.rows[0];

    await client.query(
        `UPDATE incidents
         SET status = 'RESOLVED',
             resolved_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [incident.id]
    );

    const eventMessage =
        `Monitor "${monitorName}" has recovered.`;

    await client.query(
        `INSERT INTO incident_events (
            incident_id,
            event_type,
            message,
            created_at
         )
         VALUES ($1, 'RESOLVED', $2, clock_timestamp())`,
        [incident.id, eventMessage]
    );

    const notificationTitle =
        `AlertMesh: ${monitorName} has recovered`;

    const notificationMessage =
        `Good news! Your monitor "${monitorName}" has recovered.\n\n` +
        `Incident ID: ${incident.id}\n` +
        `The incident has been marked as RESOLVED.`;

    const emailNotificationIds = await createNotifications(
        client,
        incident.project_id,
        incident.id,
        notificationTitle,
        notificationMessage,
        "EMAIL",
        "PENDING"
    );

    await createNotifications(
        client,
        incident.project_id,
        incident.id,
        notificationTitle,
        notificationMessage,
        "IN_APP",
        "SENT"
    );

    return {
        incidentId: incident.id,
        notificationIds: emailNotificationIds
    };
}

module.exports = {
    createIncident,
    reopenIncident,
    resolveIncident
};
