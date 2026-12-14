
const pool = require("../config/db");

// Check whether the user can access a project.
const getProjectAccess = async (userId, projectId) => {
    const result = await pool.query(
        `SELECT
            p.id,
            CASE
                WHEN p.owner_id = $1 THEN 'OWNER'
                ELSE pm.role
            END AS user_role
         FROM projects p
         LEFT JOIN project_members pm
            ON pm.project_id = p.id
            AND pm.user_id = $1
         WHERE p.id = $2
           AND (
                p.owner_id = $1
                OR pm.user_id = $1
           )`,
        [userId, projectId]
    );

    if (result.rows.length === 0) {
        const error = new Error("Project not found");
        error.statusCode = 404;
        throw error;
    }

    return result.rows[0];
};

// Check whether the user can access a service.
const getServiceAccess = async (userId, serviceId) => {
    const result = await pool.query(
        `SELECT
            s.id,
            s.project_id,
            CASE
                WHEN p.owner_id = $1 THEN 'OWNER'
                ELSE pm.role
            END AS user_role
         FROM services s
         JOIN projects p ON p.id = s.project_id
         LEFT JOIN project_members pm
            ON pm.project_id = p.id
            AND pm.user_id = $1
         WHERE s.id = $2
           AND (
                p.owner_id = $1
                OR pm.user_id = $1
           )`,
        [userId, serviceId]
    );

    if (result.rows.length === 0) {
        const error = new Error("Service not found");
        error.statusCode = 404;
        throw error;
    }

    return result.rows[0];
};

// Only owners and admins can modify services.
const checkManagePermission = (userRole) => {
    if (!["OWNER", "ADMIN"].includes(userRole)) {
        const error = new Error(
            "You do not have permission to modify services"
        );
        error.statusCode = 403;
        throw error;
    }
};

// Create a service inside a project.
const createService = async (userId, projectId, serviceData) => {
    const access = await getProjectAccess(userId, projectId);

    checkManagePermission(access.user_role);

    const { name, description } = serviceData;

    const result = await pool.query(
        `INSERT INTO services (
            project_id,
            name,
            description
         )
         VALUES ($1, $2, $3)
         RETURNING *`,
        [projectId, name, description ?? null]
    );

    return result.rows[0];
};

// Get all services belonging to a project.
const getServicesByProject = async (userId, projectId) => {
    await getProjectAccess(userId, projectId);

    const result = await pool.query(
        `SELECT *
         FROM services
         WHERE project_id = $1
         ORDER BY created_at DESC`,
        [projectId]
    );

    return result.rows;
};

// Get one service.
const getServiceById = async (userId, serviceId) => {
    await getServiceAccess(userId, serviceId);

    const result = await pool.query(
        `SELECT *
         FROM services
         WHERE id = $1`,
        [serviceId]
    );

    return result.rows[0];
};

// Update a service.
const updateService = async (userId, serviceId, serviceData) => {
    const access = await getServiceAccess(userId, serviceId);

    checkManagePermission(access.user_role);

    const fields = [];
    const values = [];

    const allowedFields = {
        name: "name",
        description: "description"
    };

    for (const [key, column] of Object.entries(allowedFields)) {
        if (Object.prototype.hasOwnProperty.call(serviceData, key)) {
            values.push(serviceData[key]);
            fields.push(`${column} = $${values.length}`);
        }
    }

    fields.push("updated_at = NOW()");

    values.push(serviceId);

    const result = await pool.query(
        `UPDATE services
         SET ${fields.join(", ")}
         WHERE id = $${values.length}
         RETURNING *`,
        values
    );

    return result.rows[0];
};

// Delete a service.
const deleteService = async (userId, serviceId) => {
    const access = await getServiceAccess(userId, serviceId);

    checkManagePermission(access.user_role);

    const result = await pool.query(
        `DELETE FROM services
         WHERE id = $1
         RETURNING *`,
        [serviceId]
    );

    return result.rows[0];
};

module.exports = {
    createService,
    getServicesByProject,
    getServiceById,
    updateService,
    deleteService
};
