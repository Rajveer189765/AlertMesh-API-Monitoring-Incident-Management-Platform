
const {
    createService,
    getServicesByProject,
    getServiceById,
    updateService,
    deleteService
} = require("../services/service.service");

const {
    createServiceSchema,
    updateServiceSchema
} = require("../validators/service.validator");

const { z } = require("zod");

const validateId = (id) => z.string().uuid().safeParse(id);

const handleError = (res, error, operation) => {
    if (error.statusCode === 404 || error.statusCode === 403) {
        return res.status(error.statusCode).json({
            success: false,
            message: error.message
        });
    }

    if (error.code === "23505") {
        return res.status(409).json({
            success: false,
            message: "A service with this name already exists in this project"
        });
    }

    console.error(`${operation} error:`, error);

    return res.status(500).json({
        success: false,
        message: "Something went wrong"
    });
};

// POST /api/projects/:projectId/services
const create = async (req, res) => {
    const idValidation = validateId(req.params.projectId);

    if (!idValidation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid project ID"
        });
    }

    const validation = createServiceSchema.safeParse(req.body);

    if (!validation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid service data",
            errors: validation.error.issues.map(issue => ({
                field: issue.path.join("."),
                message: issue.message
            }))
        });
    }

    try {
        const service = await createService(
            req.user.id,
            req.params.projectId,
            validation.data
        );

        return res.status(201).json({
            success: true,
            message: "Service created successfully",
            service
        });
    } catch (error) {
        return handleError(res, error, "Create service");
    }
};

// GET /api/projects/:projectId/services
const getAllByProject = async (req, res) => {
    const validation = validateId(req.params.projectId);

    if (!validation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid project ID"
        });
    }

    try {
        const services = await getServicesByProject(
            req.user.id,
            req.params.projectId
        );

        return res.status(200).json({
            success: true,
            count: services.length,
            services
        });
    } catch (error) {
        return handleError(res, error, "Get project services");
    }
};

// GET /api/services/:serviceId
const getById = async (req, res) => {
    const validation = validateId(req.params.serviceId);

    if (!validation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid service ID"
        });
    }

    try {
        const service = await getServiceById(
            req.user.id,
            req.params.serviceId
        );

        return res.status(200).json({
            success: true,
            service
        });
    } catch (error) {
        return handleError(res, error, "Get service");
    }
};

// PATCH /api/services/:serviceId
const update = async (req, res) => {
    const idValidation = validateId(req.params.serviceId);

    if (!idValidation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid service ID"
        });
    }

    const validation = updateServiceSchema.safeParse(req.body);

    if (!validation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid service data",
            errors: validation.error.issues.map(issue => ({
                field: issue.path.join("."),
                message: issue.message
            }))
        });
    }

    try {
        const service = await updateService(
            req.user.id,
            req.params.serviceId,
            validation.data
        );

        return res.status(200).json({
            success: true,
            message: "Service updated successfully",
            service
        });
    } catch (error) {
        return handleError(res, error, "Update service");
    }
};

// DELETE /api/services/:serviceId
const remove = async (req, res) => {
    const validation = validateId(req.params.serviceId);

    if (!validation.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid service ID"
        });
    }

    try {
        const service = await deleteService(
            req.user.id,
            req.params.serviceId
        );

        return res.status(200).json({
            success: true,
            message: "Service deleted successfully",
            service
        });
    } catch (error) {
        return handleError(res, error, "Delete service");
    }
};

module.exports = {
    create,
    getAllByProject,
    getById,
    update,
    remove
};
