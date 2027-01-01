const { z } = require("zod");

const idSchema = z.string().uuid();

// For router.param(): answers 400 if the ID in the URL is not a UUID.
const validateId = (resource) => (req, res, next, id) => {
    if (idSchema.safeParse(id).success) return next();

    return res.status(400).json({
        success: false,
        message: `Invalid ${resource} ID`
    });
};

module.exports = { validateId };
