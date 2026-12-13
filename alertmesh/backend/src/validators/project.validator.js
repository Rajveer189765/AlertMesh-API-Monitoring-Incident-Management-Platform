
const { z } = require("zod");

const createProjectSchema = z.object({
    name: z.string().trim().min(1).max(100),

    description: z.string().trim().max(1000).nullable().optional(),

    timezone: z.string().trim().min(1).max(50).default("Asia/Kolkata")
}).strict();

const updateProjectSchema = z.object({
    name: z.string().trim().min(1).max(100).optional(),

    description: z.string().trim().max(1000).nullable().optional(),

    timezone: z.string().trim().min(1).max(50).optional()
}).strict().refine(
    (data) => Object.keys(data).length > 0,
    {
        message: "At least one field must be provided"
    }
);

module.exports = {
    createProjectSchema,
    updateProjectSchema
};
