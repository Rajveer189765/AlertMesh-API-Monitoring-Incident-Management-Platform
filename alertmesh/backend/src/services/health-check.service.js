const { fetch } = require("undici");

const { validateMonitorUrl } = require("../utils/url-validator");
const { createPinnedDispatcher } = require("../utils/pinned-dispatcher");

// Rejects when the signal does. Needed for DNS lookups, which cannot be
// cancelled; a late answer is ignored.
function beforeDeadline(promise, signal) {
    return new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        promise.then(resolve, reject);
    });
}

async function performHealthCheck(
    url,
    expectedStatusCode = 200,
    timeoutMs = 5000,
    method = "GET"
) {
    const startTime = performance.now();

    // One limit for the whole check: DNS, connection and response.
    const signal = AbortSignal.timeout(timeoutMs);

    let dispatcher;

    try {
        // 1. Validate URL and resolve DNS
        const validation = await beforeDeadline(validateMonitorUrl(url), signal);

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
            validation.addresses,
            signal
        );

        // 4. Perform HTTP request through Undici
        const response = await fetch(url, {
            method,
            dispatcher,
            signal,
            redirect: "manual"
        });

        // 5. Measure response time
        const responseTime = Math.round(performance.now() - startTime);

        if (response.body) {
            await response.body.cancel().catch(() => { });
        }

        // Three digits are enough for HTTP, but only these have a meaning, and
        // the database accepts no others. Not storing the check would hide the
        // outage.
        if (response.status < 100 || response.status > 599) {
            return {
                success: false,
                statusCode: null,
                responseTimeMs: responseTime,
                errorType: "INVALID_STATUS",
                errorMessage: `The server answered with the invalid status code ${response.status}`
            };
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
        // 6. Release dispatcher resources. close() would wait for a
        // connection attempt that is still running, past the deadline.
        if (dispatcher) {
            await dispatcher.destroy();
        }
    }
}

module.exports = { performHealthCheck };