
const net = require("node:net");
const dns = require("node:dns/promises");

const { isPublicAddress } = require("./ip-address");

function isLocalMonitoringEnabled() {
    return (
        process.env.NODE_ENV === "development" &&
        process.env.ALLOW_LOCAL_MONITORING === "true"
    );
}

function isLoopbackIPv4(ip) {
    return ip === "127.0.0.1";
}

function isLoopbackIPv6(ip) {
    return ip.toLowerCase() === "::1";
}

function isAllowedLoopbackAddress(address) {
    const family = net.isIP(address);

    if (family === 4) {
        return isLoopbackIPv4(address);
    }

    if (family === 6) {
        return isLoopbackIPv6(address);
    }

    return false;
}

async function resolveAddresses(hostname) {
    if (net.isIP(hostname) !== 0) return [hostname];

    const results = await dns.lookup(hostname, {
        all: true,
        verbatim: true
    });

    return results.map(result => result.address);
}

async function validateResolvedHostname(hostname, allowLocal = false) {
    let addresses;

    try {
        addresses = await resolveAddresses(hostname);
    } catch {
        addresses = [];
    }

    if (addresses.length === 0) {
        return {
            valid: false,
            reason: "DNS_RESOLUTION_FAILED",
            addresses
        };
    }

    // One prohibited address is enough to reject the host. With local
    // monitoring, every address must be loopback instead.
    const valid = addresses.every(isPublicAddress) ||
        (allowLocal && addresses.every(isAllowedLoopbackAddress));

    return {
        valid,
        reason: valid ? null : "BLOCKED_IP_ADDRESS",
        addresses
    };
}

async function validateMonitorUrl(url) {
    let parsedUrl;

    try {
        parsedUrl = new URL(url);
    } catch {
        return {
            valid: false,
            reason: "INVALID_URL"
        };
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        return {
            valid: false,
            reason: "UNSUPPORTED_PROTOCOL"
        };
    }

    // Reject credentials embedded in monitor URLs.
    if (parsedUrl.username || parsedUrl.password) {
        return {
            valid: false,
            reason: "URL_CONTAINS_CREDENTIALS"
        };
    }

    const hostname = parsedUrl.hostname
        .toLowerCase()
        .replace(/^\[|\]$/g, "");

    const localHosts = [
        "localhost",
        "localhost.localdomain",
        "127.0.0.1",
        "::1"
    ];

    const isLocalHost = localHosts.includes(hostname);
    const allowLocal = isLocalMonitoringEnabled();

    // Local targets are always blocked outside explicitly enabled development.
    if (isLocalHost && !allowLocal) {
        return {
            valid: false,
            reason: "BLOCKED_HOSTNAME"
        };
    }

    // Do not allow arbitrary hostnames that resolve to loopback,
    // even when development localhost monitoring is enabled.
    const dnsValidation = await validateResolvedHostname(
        hostname,
        isLocalHost && allowLocal
    );

    if (!dnsValidation.valid) {
        return dnsValidation;
    }

    return {
        valid: true,
        reason: null,
        addresses: dnsValidation.addresses
    };
}

module.exports = {
    validateMonitorUrl,
    validateResolvedHostname
};
