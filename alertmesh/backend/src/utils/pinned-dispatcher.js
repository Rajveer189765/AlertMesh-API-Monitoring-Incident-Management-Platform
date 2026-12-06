const net = require("node:net");
const { Agent } = require("undici");

function createPinnedDispatcher(hostname, validatedAddresses) {
    if (!Array.isArray(validatedAddresses) || validatedAddresses.length === 0) {
        throw new Error("No validated IP addresses provided");
    }

    const normalizedHostname = hostname
        .toLowerCase()
        .replace(/^\[|\]$/g, "");

    // Keep only valid IP addresses.
    const pinnedAddresses = validatedAddresses
        .map(address => ({
            address,
            family: net.isIP(address)
        }))
        .filter(item => item.family !== 0);

    if (pinnedAddresses.length === 0) {
        throw new Error("No valid pinned IP addresses available");
    }

    function pinnedLookup(requestedHostname, options, callback) {
        const requested = requestedHostname
            .toLowerCase()
            .replace(/^\[|\]$/g, "");

        // Reject unexpected hostname lookups.
        if (requested !== normalizedHostname) {
            const error = new Error("Unexpected hostname lookup");
            error.code = "ENOTFOUND";
            return callback(error);
        }

        // Respect requested IP family.
        const matchingAddresses = pinnedAddresses.filter(item =>
            !options.family || options.family === 0 ||
            item.family === options.family
        );

        if (matchingAddresses.length === 0) {
            const error = new Error("No validated address for requested IP family");
            error.code = "ENOTFOUND";
            return callback(error);
        }

        // Node's lookup API supports returning all addresses.
        if (options.all) {
            return callback(null, matchingAddresses);
        }

        const selected = matchingAddresses[0];

        return callback(
            null,
            selected.address,
            selected.family
        );
    }

    return new Agent({
        connect: {
            lookup: pinnedLookup
        }
    });
}

module.exports = { createPinnedDispatcher };