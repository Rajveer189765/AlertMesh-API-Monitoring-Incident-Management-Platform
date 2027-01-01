const net = require("node:net");
const { Agent, buildConnector } = require("undici");

// signal: optional, closes connections that are still being opened when aborted.
function createPinnedDispatcher(hostname, validatedAddresses, signal) {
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

    function pinnedLookup(requestedHostname, options, done) {
        // Answer later, like a real DNS lookup. Answering at once connects
        // before undici has configured the socket, and on Windows the socket
        // then never reports which address it reached.
        const callback = (...result) => process.nextTick(done, ...result);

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

    const validated = new net.BlockList();

    pinnedAddresses.forEach(({ address, family }) => {
        validated.addAddress(address, family === 4 ? "ipv4" : "ipv6");
    });

    const openConnection = buildConnector({ lookup: pinnedLookup });

    // Last check, on the real connection and before any request is sent. It
    // also covers URLs with an IP address, which never use the lookup above.
    function connect(options, callback) {
        const pending = openConnection(options, (error, socket) => {
            signal?.removeEventListener("abort", stop);
            if (error) return callback(error);

            const address = socket.remoteAddress;
            const family = net.isIP(address || "");

            if (
                family !== 0 &&
                validated.check(address, family === 4 ? "ipv4" : "ipv6")
            ) {
                return callback(null, socket);
            }

            socket.destroy();

            // Without an address the connection has already been closed.
            const failure = new Error(
                family === 0
                    ? "Connection closed before it could be verified"
                    : "Connected to an address that was not validated"
            );
            failure.code = family === 0 ? "ECONNRESET" : "BLOCKED_IP_ADDRESS";

            return callback(failure);
        });

        const stop = () => pending.destroy(signal.reason);
        signal?.addEventListener("abort", stop, { once: true });

        return pending;
    }

    return new Agent({ connect });
}

module.exports = { createPinnedDispatcher };