const { fetch } = require("undici");

const { validateMonitorUrl } = require("../utils/url-validator");
const { createPinnedDispatcher } = require("../utils/pinned-dispatcher");

async function performHealthCheck(
    url,
    expectedStatusCode = 200,
    timeoutMs = 5000,
    method = "GET"
) {
    const startTime = performance.now();

    let dispatcher;

    try {
        // 1. Validate URL and resolve DNS
        const validation = await validateMonitorUrl(url);

        if (!validation.valid) {
            return {
                success: false,
                statusCode: null,
                responseTimeMs: Math.round(performance.now() - startTime),
                errorType: validation.reason,
                errorMessage: "Monitor URL validation failed"
            };
        }

        // 2. Extract hostname from URL
        const hostname = new URL(url).hostname
            .toLowerCase()
            .replace(/^\[|\]$/g, "");

        // 3. Create DNS-pinned dispatcher
        dispatcher = createPinnedDispatcher(
            hostname,
            validation.addresses
        );

        // 4. Perform HTTP request through Undici
        const response = await fetch(url, {
            method,
            dispatcher,
            signal: AbortSignal.timeout(timeoutMs),
            redirect: "manual"
        });

        // 5. Measure response time
        const responseTime = Math.round(performance.now() - startTime);

        if (response.body) {
            await response.body.cancel().catch(() => { });
        }

        return {
            success: response.status === expectedStatusCode,
            statusCode: response.status,
            responseTimeMs: responseTime,
            errorType: null,
            errorMessage: null
        };

    } catch (error) {
        const isTimeout =
            error.name === "TimeoutError" ||
            error.name === "AbortError";

        // Set by the pinned dispatcher; fetch wraps connection errors.
        if (error.cause?.code === "BLOCKED_IP_ADDRESS") {
            return {
                success: false,
                statusCode: null,
                responseTimeMs: Math.round(performance.now() - startTime),
                errorType: error.cause.code,
                errorMessage: error.cause.message
            };
        }

        return {
            success: false,
            statusCode: null,
            responseTimeMs: Math.round(performance.now() - startTime),
            errorType: isTimeout ? "TIMEOUT" : "NETWORK_ERROR",
            errorMessage: isTimeout
                ? `Request timed out after ${timeoutMs}ms`
                : error.message
        };

    } finally {
        // 6. Release dispatcher resources
        if (dispatcher) {
            await dispatcher.close();
        }
    }
}

module.exports = { performHealthCheck };