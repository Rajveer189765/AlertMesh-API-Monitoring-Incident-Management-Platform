require("dotenv").config();

require("./config/env").requireValidEnvironment();

const app = require("./app");
const { exitOnSignals } = require("./utils/shutdown");

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, (error) => {
    // For example, the port is already in use.
    if (error) throw error;

    console.log(`AlertMesh API running on port ${server.address().port}`);
});

exitOnSignals("AlertMesh API", (timeoutMs) => new Promise((resolve) => {
    // Browsers keep connections open after a response. Close those as soon as
    // they are idle, so that only running requests are waited for.
    const closeIdle = setInterval(() => server.closeIdleConnections(), 100);

    const deadline = setTimeout(() => {
        clearInterval(closeIdle);
        server.closeAllConnections();
        resolve(false);
    }, timeoutMs);

    // Stops accepting connections; the callback runs when all are closed.
    server.close(() => {
        clearInterval(closeIdle);
        clearTimeout(deadline);
        resolve(true);
    });
}));
