const { z } = require("zod");

const withoutNull = (value) => !value.includes("\0");
const NULL_MESSAGE = "Must not contain null characters";

// PostgreSQL cannot store the null character in text.
const text = () => z.string().trim().refine(withoutNull, NULL_MESSAGE);

const url = () => z.string().url().refine(withoutNull, NULL_MESSAGE).max(2048);

const paginationSchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0)
});

module.exports = { paginationSchema, text, url };
