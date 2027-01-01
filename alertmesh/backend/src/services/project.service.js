
const crypto = require("node:crypto");

const pool = require("../config/db");
const { withTransaction } = require("../db/transaction");

const createProject = async (userId, projectData) => {
    const { name, description, timezone } = projectData;

    const baseSlug = name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, 85)
        .replace(/^-|-$/g, "") || "project";

    return withTransaction(async (client) => {
        let project = null;

        // Slugs are unique across all users. After "name" and "name-2" to
        // "name-10", a random ending is used, so popular names cannot run out.
        // If another transaction is creating the same slug, the insert waits for
        // it, and then either succeeds or returns no row.
        for (let attempt = 1; attempt <= 15; attempt++) {
            let slug = baseSlug;

            if (attempt > 10) slug += `-${crypto.randomBytes(4).toString("hex")}`;
            else if (attempt > 1) slug += `-${attempt}`;

            const result = await client.query(
                `INSERT INTO projects (
                    name,
                    slug,
                    description,
                    owner_id,
                    timezone
                )
                VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (slug) DO NOTHING
                RETURNING *`,
                [
                    name,
                    slug,
                    description ?? null,
                    userId,
                    timezone
                ]
            );

            if (result.rows.length > 0) {
                project = result.rows[0];
                break;
            }
        }

        if (!project) {
            const error = new Error(
                "Unable to generate a unique project slug"
            );
            error.statusCode = 409;
            throw error;
        }

        // Record the owner in project_members as well.
        await client.query(
            `INSERT INTO project_members (
                project_id,
                user_id,
                role
            )
            VALUES ($1, $2, 'OWNER')`,
            [project.id, userId]
        );

        return project;
    });
};


const getProjects = async (userId) => {
    const result = await pool.query(
        `SELECT
            p.*,
            CASE
                WHEN p.owner_id = $1 THEN 'OWNER'
                ELSE COALESCE(pm.role, 'MEMBER')
            END AS user_role
         FROM projects p
         LEFT JOIN project_members pm
            ON pm.project_id = p.id
            AND pm.user_id = $1
         WHERE p.owner_id = $1
            OR pm.user_id = $1
         ORDER BY p.created_at DESC`,
        [userId]
    );

    return result.rows;
};


const getProjectById = async (userId, projectId) => {
    const result = await pool.query(
        `SELECT
            p.*,
            CASE
                WHEN p.owner_id = $1 THEN 'OWNER'
                ELSE COALESCE(pm.role, 'MEMBER')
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


const updateProject = async (userId, projectId, projectData) => {
    // Only the project owner can update project details.
    const fields = [];
    const values = [];

    const allowedFields = {
        name: "name",
        description: "description",
        timezone: "timezone"
    };

    for (const [key, column] of Object.entries(allowedFields)) {
        if (Object.prototype.hasOwnProperty.call(projectData, key)) {
            values.push(projectData[key]);
            fields.push(`${column} = $${values.length}`);
        }
    }

    fields.push("updated_at = NOW()");

    values.push(projectId);
    values.push(userId);

    const result = await pool.query(
        `UPDATE projects
         SET ${fields.join(", ")}
         WHERE id = $${values.length - 1}
            AND owner_id = $${values.length}
         RETURNING *`,
        values
    );

    if (result.rows.length === 0) {
        const error = new Error("Project not found or access denied");
        error.statusCode = 404;
        throw error;
    }

    return result.rows[0];
};


const deleteProject = async (userId, projectId) => {
    // Only the owner can delete a project.
    const result = await pool.query(
        `DELETE FROM projects
         WHERE id = $1
           AND owner_id = $2
         RETURNING *`,
        [projectId, userId]
    );

    if (result.rows.length === 0) {
        const error = new Error("Project not found or access denied");
        error.statusCode = 404;
        throw error;
    }

    return result.rows[0];
};


module.exports = {
    createProject,
    getProjects,
    getProjectById,
    updateProject,
    deleteProject
};
