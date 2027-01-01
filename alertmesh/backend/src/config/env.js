const net = require("node:net");

const MIN_SECRET_LENGTH = 32;
const DEFAULT_CORS_ORIGIN = "http://localhost:5173";

const splitList = (value) => value.split(",").map((item) => item.trim());

const isWholeNumber = (value, min, max) =>
    /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max;

// Exactly what a browser sends as Origin: no path, no slash at the end.
function isOrigin(value) {
    try {
        const { origin, protocol } = new URL(value);
        return ["http:", "https:"].includes(protocol) && origin === value;
    } catch {
        return false;
    }
}

// The names that Express knows, an IP address, or a network such as 10.0.0.0/8.
function isProxyAddress(value) {
    if (["loopback", "linklocal", "uniquelocal"].includes(value)) return true;

    const [address, prefix, ...rest] = value.split("/");
    const family = net.isIP(address);

    return family !== 0 && rest.length === 0 && (
        prefix === undefined || isWholeNumber(prefix, 1, family === 4 ? 32 : 128)
    );
}

function getCorsOrigins(env = process.env) {
    return splitList(env.CORS_ORIGIN || DEFAULT_CORS_ORIGIN);
}

// The value for the Express setting "trust proxy". It decides whether the
// X-Forwarded-For header is believed, and so whom the rate limits count.
function getTrustProxy(env = process.env) {
    const value = env.TRUST_PROXY;

    if (!value || value === "false") return false;

    return /^\d+$/.test(value) ? Number(value) : splitList(value);
}

// Optional time limits. An empty value means the default.
const TIME_LIMITS = {
    SHUTDOWN_TIMEOUT_SECONDS: { min: 1, max: 600, default: 20 },
    EMAIL_RECOVERY_WINDOW_MINUTES: { min: 1, max: 7 * 24 * 60, default: 60 }
};

function getTimeLimit(name, env = process.env) {
    const { min, max, default: defaultValue } = TIME_LIMITS[name];

    if (!env[name]) return defaultValue;

    if (!isWholeNumber(env[name], min, max)) {
        throw new Error(`${name} must be a whole number from ${min} to ${max}`);
    }

    return Number(env[name]);
}

// Browsers send Secure cookies only over https, which local development does not
// have. checkEnvironment warns if this looks wrong.
function usesSecureCookies(env = process.env) {
    return env.NODE_ENV === "production";
}

// Lists all problems at once. Messages name the variable but never its value,
// because it could be a secret in the wrong place.
// api: false checks only what the worker needs.
function checkEnvironment(env, { api = true } = {}) {
    const errors = [];
    const warnings = [];
    const isProduction = env.NODE_ENV === "production";

    if (!["development", "test", "production", "", undefined].includes(env.NODE_ENV)) {
        errors.push("NODE_ENV must be development, test or production");
    }

    for (const name of ["DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD"]) {
        if (!env[name]) errors.push(`${name} is required`);
    }

    if (!env.DB_PORT) {
        errors.push("DB_PORT is required");
    } else if (!isWholeNumber(env.DB_PORT, 1, 65535)) {
        errors.push("DB_PORT must be a port number");
    }

    for (const name of api ? ["SHUTDOWN_TIMEOUT_SECONDS"] : Object.keys(TIME_LIMITS)) {
        try {
            getTimeLimit(name, env);
        } catch (error) {
            errors.push(error.message);
        }
    }

    if (!api) {
        if (env.SMTP_PORT && !isWholeNumber(env.SMTP_PORT, 1, 65535)) {
            errors.push("SMTP_PORT must be a port number");
        }
        if (env.SMTP_SECURE && !["true", "false"].includes(env.SMTP_SECURE)) {
            errors.push('SMTP_SECURE must be "true" or "false"');
        }
        return { errors, warnings };
    }

    if (env.PORT && !isWholeNumber(env.PORT, 0, 65535)) {
        errors.push("PORT must be a port number");
    }

    const secret = env.JWT_SECRET?.trim() ?? "";

    if (secret === "") {
        errors.push("JWT_SECRET is required");
    } else if (secret.length < MIN_SECRET_LENGTH) {
        (isProduction ? errors : warnings).push(
            `JWT_SECRET must have at least ${MIN_SECRET_LENGTH} characters in production`
        );
    }

    if (isProduction && !env.CORS_ORIGIN) {
        errors.push("CORS_ORIGIN is required in production");
    } else if (!getCorsOrigins(env).every(isOrigin)) {
        errors.push(
            "CORS_ORIGIN must list exact origins, such as https://app.example.com, separated by commas"
        );
    } else if (isProduction && !getCorsOrigins(env).every((item) => item.startsWith("https:"))) {
        errors.push("CORS_ORIGIN must use https in production");
    }

    if (!usesSecureCookies(env)) {
        const effect = "so the refresh cookie is sent without Secure and the production checks are off";

        if (!env.NODE_ENV) {
            warnings.push(`NODE_ENV is not set, ${effect}. Set it to production when deployed`);
        } else if (getCorsOrigins(env).some((item) => item.startsWith("https:"))) {
            warnings.push(`NODE_ENV is not production although CORS_ORIGIN uses https, ${effect}`);
        }
    }

    const proxy = getTrustProxy(env);

    // "true" would believe every client: anyone could invent an IP address and
    // get around the rate limits.
    if (proxy !== false && !(Array.isArray(proxy)
        ? proxy.every(isProxyAddress)
        : proxy <= 10)) {
        errors.push(
            "TRUST_PROXY must be false, the number of proxies (up to 10), or their addresses"
        );
    }

    return { errors, warnings };
}

// Call this before loading anything that reads the settings.
function requireValidEnvironment(options) {
    const { errors, warnings } = checkEnvironment(process.env, options);

    warnings.forEach((warning) => console.warn(`Warning: ${warning}`));

    if (errors.length === 0) return;

    console.error("Cannot start, the environment is not valid:");
    errors.forEach((error) => console.error(`  - ${error}`));
    process.exit(1);
}

module.exports = {
    checkEnvironment,
    getCorsOrigins,
    getTimeLimit,
    getTrustProxy,
    requireValidEnvironment,
    usesSecureCookies
};
