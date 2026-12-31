
const { z } = require("zod");

const createServiceSchema = z.object({
    name: z.string()
        .trim()
        .min(1, "Service name is required")
        .max(100, "Service name cannot exceed 100 characters"),

    description: z.string()
        .trim()
        .max(1000, "Description cannot exceed 1000 characters")
        .nullable()
        .optional()
}).strict();

const updateServiceSchema = z.object({
    name: z.string()
        .trim()
        .min(1, "Service name cannot be empty")
        .max(100, "Service name cannot exceed 100 characters")
        .optional(),

    description: z.string()
        .trim()
        .max(1000, "Description cannot exceed 1000 characters")
        .nullable()
        .optional()
})
.strict()
.refine(
    data => Object.keys(data).length > 0,
    "At least one field must be provided"
);

module.exports = {
    createServiceSchema,
    updateServiceSchema
};
