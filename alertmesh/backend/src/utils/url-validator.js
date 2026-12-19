
const net = require("node:net");
const dns = require("node:dns/promises");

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

function isPrivateIPv4(ip) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;

    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 127) return true;

    return false;
}

function isPrivateIPv6(ip) {
    const normalizedIp = ip.toLowerCase();

    if (normalizedIp === "::1") return true;

    const halves = normalizedIp.split("::");

    if (halves.length > 2) return false;

    const left = halves[0] ? halves[0].split(":") : [];
    const right = halves[1] ? halves[1].split(":") : [];

    const missingGroups = 8 - left.length - right.length;

    if (missingGroups < 0) return false;

    const groups = [
        ...left,
        ...Array(missingGroups).fill("0"),
        ...right
    ];

    if (groups.length !== 8) return false;

    const first = parseInt(groups[0], 16);

    const uniqueLocal = (first & 0xfe00) === 0xfc00;
    const linkLocal = (first & 0xffc0) === 0xfe80;

    return uniqueLocal || linkLocal;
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

async function validateResolvedHostname(hostname, allowLocal = false) {
    try {
        const ipFamily = net.isIP(hostname);

        // Direct IP address.
        if (ipFamily !== 0) {
            const isLoopback = isAllowedLoopbackAddress(hostname);

            if (isLoopback && !allowLocal) {
                return {
                    valid: false,
                    reason: "BLOCKED_IP_ADDRESS",
                    addresses: [hostname]
                };
            }

            if (
                isLoopback &&
                allowLocal
            ) {
                return {
                    valid: true,
                    reason: null,
                    addresses: [hostname]
                };
            }

            const isBlocked = ipFamily === 4
                ? isPrivateIPv4(hostname)
                : isPrivateIPv6(hostname);

            return {
                valid: !isBlocked,
                reason: isBlocked ? "BLOCKED_IP_ADDRESS" : null,
                addresses: [hostname]
            };
        }

        const results = await dns.lookup(hostname, {
            all: true,
            verbatim: true
        });

        if (results.length === 0) {
            return {
                valid: false,
                reason: "DNS_RESOLUTION_FAILED",
                addresses: []
            };
        }

        // When local monitoring is enabled, every resolved address
        // must be loopback. Mixed or unexpected DNS results are rejected.
        if (allowLocal) {
            const allLoopback = results.every(result =>
                isAllowedLoopbackAddress(result.address)
            );

            if (allLoopback) {
                return {
                    valid: true,
                    reason: null,
                    addresses: results.map(item => item.address)
                };
            }
        }

        // Reject any hostname resolving to a blocked address.
        for (const result of results) {
            const isBlocked = result.family === 4
                ? isPrivateIPv4(result.address)
                : isPrivateIPv6(result.address);

            if (isBlocked) {
                return {
                    valid: false,
                    reason: "BLOCKED_IP_ADDRESS",
                    addresses: results.map(item => item.address)
                };
            }
        }

        return {
            valid: true,
            reason: null,
            addresses: results.map(item => item.address)
        };

    } catch (error) {
        return {
            valid: false,
            reason: "DNS_RESOLUTION_FAILED",
            addresses: []
        };
    }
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
            reason: "INVALID_URL"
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
