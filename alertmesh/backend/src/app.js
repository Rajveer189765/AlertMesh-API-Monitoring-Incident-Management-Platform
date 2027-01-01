
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");

const pool = require("./config/db");
const { getCorsOrigins, getTrustProxy } = require("./config/env");
const { handleError, handleNotFound } = require("./middleware/error.middleware");

const authRoutes = require("./routes/auth.routes");
const monitorRoutes = require("./routes/monitor.routes");
const incidentRoutes = require("./routes/incident.routes");
const projectRoutes = require("./routes/project.routes");
const serviceRoutes = require("./routes/service.routes");
const notificationRoutes = require("./routes/notification.routes");

const app = express();

app.set("trust proxy", getTrustProxy());

app.use(cors({
    origin: getCorsOrigins(),
    credentials: true
}));

app.use(express.json());
app.use(cookieParser());

app.use("/api/auth", authRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/services", serviceRoutes);
app.use("/api/monitors", monitorRoutes);
app.use("/api/incidents", incidentRoutes);
app.use("/api/notifications", notificationRoutes);

app.get("/api/health", (req, res) => {
    res.json({
        success: true,
        message: "AlertMesh API is running"
    });
});

app.get("/api/health/db", async (req, res) => {
    try {
        const result = await pool.query("SELECT NOW()");

        res.json({
            success: true,
            message: "Database connection successful",
            time: result.rows[0].now
        });
    } catch (error) {
        console.error("Database connection failed:", error);

        res.status(500).json({
            success: false,
            message: "Database connection failed"
        });
    }
});

app.use(handleNotFound);
app.use(handleError);

module.exports = app;
