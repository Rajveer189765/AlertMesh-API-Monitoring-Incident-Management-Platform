const handleNotFound = (req, res) => {
    res.status(404).json({ success: false, message: "Route not found" });
};

const CLIENT_ERRORS = {
    "entity.parse.failed": "The request body is not valid JSON",
    "entity.too.large": "The request body is too large"
};

// Catches what the controllers do not handle. Without it, Express answers with
// an HTML page, which contains the stack trace outside production.
// Express recognizes an error handler by its four parameters.
const handleError = (error, req, res, next) => {
    if (res.headersSent) return next(error);

    const status = error.status ?? error.statusCode;

    if (status >= 400 && status < 500) {
        return res.status(status).json({
            success: false,
            message: CLIENT_ERRORS[error.type] ?? "Invalid request"
        });
    }

    console.error("Unexpected error:", error);

    return res.status(500).json({
        success: false,
        message: "Something went wrong"
    });
};

module.exports = { handleError, handleNotFound };
