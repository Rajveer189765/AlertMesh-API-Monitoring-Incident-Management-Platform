
const {
    createProject,
    getProjects,
    getProjectById,
    updateProject,
    deleteProject
} = require("../services/project.service");

const {
    createProjectSchema,
    updateProjectSchema
} = require("../validators/project.validator");

const { z } = require("zod");


const validateProjectId = (projectId) => {
    return z.string().uuid().safeParse(projectId);
};


const create = async (req, res) => {
    const validation = createProjectSchema.safeParse(req.body);

    if (!validation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid project data",
            errors: validation.error.issues.map(issue => ({
                field: issue.path.join("."),
                message: issue.message
            }))
        });
    }

    try {
        const project = await createProject(
            req.user.id,
            validation.data
        );

        return res.status(201).json({
            success: true,
            message: "Project created successfully",
            project
        });

    } catch (error) {
        if (error.statusCode === 409) {
            return res.status(409).json({
                success: false,
                message: error.message
            });
        }

        console.error("Create project error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};


const getAll = async (req, res) => {
    try {
        const projects = await getProjects(req.user.id);

        return res.status(200).json({
            success: true,
            count: projects.length,
            projects
        });

    } catch (error) {
        console.error("Get projects error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};


const getById = async (req, res) => {
    const validation = validateProjectId(req.params.projectId);

    if (!validation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid project ID"
        });
    }

    try {
        const project = await getProjectById(
            req.user.id,
            req.params.projectId
        );

        return res.status(200).json({
            success: true,
            project
        });

    } catch (error) {
        if (error.statusCode === 404) {
            return res.status(404).json({
                success: false,
                message: error.message
            });
        }

        console.error("Get project error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};


const update = async (req, res) => {
    const idValidation = validateProjectId(req.params.projectId);

    if (!idValidation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid project ID"
        });
    }

    const validation = updateProjectSchema.safeParse(req.body);

    if (!validation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid project data",
            errors: validation.error.issues.map(issue => ({
                field: issue.path.join("."),
                message: issue.message
            }))
        });
    }

    try {
        const project = await updateProject(
            req.user.id,
            req.params.projectId,
            validation.data
        );

        return res.status(200).json({
            success: true,
            message: "Project updated successfully",
            project
        });

    } catch (error) {
        if (error.statusCode === 404) {
            return res.status(404).json({
                success: false,
                message: error.message
            });
        }

        console.error("Update project error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};


const remove = async (req, res) => {
    const validation = validateProjectId(req.params.projectId);

    if (!validation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid project ID"
        });
    }

    try {
        const project = await deleteProject(
            req.user.id,
            req.params.projectId
        );

        return res.status(200).json({
            success: true,
            message: "Project deleted successfully",
            project
        });

    } catch (error) {
        if (error.statusCode === 404) {
            return res.status(404).json({
                success: false,
                message: error.message
            });
        }

        console.error("Delete project error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};


module.exports = {
    create,
    getAll,
    getById,
    update,
    remove
};
