
const {
    getIncidents,
    getIncidentById,
    acknowledgeIncident,
    resolveIncidentManually
} = require("../services/incident-api.service");

const { z } = require("zod");

const incidentIdSchema = z.string().uuid();

const validateIncidentId = (incidentId, res) => {
    const validation = incidentIdSchema.safeParse(incidentId);

    if (!validation.success) {
        res.status(400).json({
            success: false,
            message: "Invalid incident ID"
        });

        return false;
    }

    return true;
};

// GET /api/incidents
const getAll = async (req, res) => {
    try {
        const incidents = await getIncidents(req.user.id);

        return res.status(200).json({
            success: true,
            count: incidents.length,
            incidents
        });

    } catch (error) {
        console.error("Get incidents error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};

// GET /api/incidents/:incidentId
const getById = async (req, res) => {
    if (!validateIncidentId(req.params.incidentId, res)) {
        return;
    }

    try {
        const incident = await getIncidentById(
            req.user.id,
            req.params.incidentId
        );

        return res.status(200).json({
            success: true,
            incident
        });

    } catch (error) {
        if (error.statusCode === 404) {
            return res.status(404).json({
                success: false,
                message: error.message
            });
        }

        console.error("Get incident by ID error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};

// PATCH /api/incidents/:incidentId/acknowledge
const acknowledge = async (req, res) => {
    if (!validateIncidentId(req.params.incidentId, res)) {
        return;
    }

    try {
        const incident = await acknowledgeIncident(
            req.user.id,
            req.params.incidentId
        );

        return res.status(200).json({
            success: true,
            message: "Incident acknowledged successfully",
            incident
        });

    } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 409) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        console.error("Acknowledge incident error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};

// PATCH /api/incidents/:incidentId/resolve
const resolve = async (req, res) => {
    if (!validateIncidentId(req.params.incidentId, res)) {
        return;
    }

    try {
        const incident = await resolveIncidentManually(
            req.user.id,
            req.params.incidentId
        );

        return res.status(200).json({
            success: true,
            message: "Incident resolved successfully",
            incident
        });

    } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 409) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        console.error("Resolve incident error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong"
        });
    }
};

module.exports = {
    getAll,
    getById,
    acknowledge,
    resolve
};
