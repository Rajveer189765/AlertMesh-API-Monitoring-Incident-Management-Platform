
const { z } = require("zod");

const { text } = require("./common");

const createProjectSchema = z.object({
    name: text().min(1).max(100),

    description: text().max(1000).nullable().optional(),

    timezone: text().min(1).max(50).default("Asia/Kolkata")
}).strict();

const updateProjectSchema = z.object({
    name: text().min(1).max(100).optional(),

    description: text().max(1000).nullable().optional(),

    timezone: text().min(1).max(50).optional()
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
