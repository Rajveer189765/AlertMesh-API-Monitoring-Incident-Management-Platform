const net = require("node:net");

// Sources: the IANA special-purpose address registries for IPv4 and IPv6.
const BLOCKED_IPV4 = [
    ["0.0.0.0", 8],        // "This network"; reaches the local machine on Linux
    ["10.0.0.0", 8],       // Private
    ["100.64.0.0", 10],    // Shared by internet providers (CGNAT)
    ["127.0.0.0", 8],      // Loopback
    ["168.63.129.16", 32], // Azure platform services: public range, internal use
    ["169.254.0.0", 16],   // Link-local, including cloud metadata
    ["172.16.0.0", 12],    // Private
    ["192.0.0.0", 24],     // Protocol assignments
    ["192.0.2.0", 24],     // Documentation
    ["192.88.99.0", 24],   // Former 6to4 relays
    ["192.168.0.0", 16],   // Private
    ["198.18.0.0", 15],    // Benchmarking
    ["198.51.100.0", 24],  // Documentation
    ["203.0.113.0", 24],   // Documentation
    ["224.0.0.0", 4],      // Multicast
    ["240.0.0.0", 4]       // Reserved and broadcast
];

// Only 2000::/3 is public. Everything else is blocked without being listed:
// loopback, private, link-local, multicast, IPv4-mapped (::ffff:0:0/96),
// IPv4-compatible (::/96) and NAT64 (64:ff9b::/96).
const PUBLIC_IPV6 = [["2000::", 3]];

const BLOCKED_IPV6 = [
    ["2001::", 23],        // Protocol assignments, including Teredo
    ["2001:db8::", 32],    // Documentation
    ["2002::", 16],        // 6to4, carries an IPv4 address
    ["3fff::", 20]         // Documentation
];

// ISATAP carries an IPv4 address in the last 32 bits, under any prefix.
const ISATAP = /(::|:0:|:200:)5efe:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/;

function createList(subnets, type) {
    const list = new net.BlockList();
    subnets.forEach(([address, prefix]) => list.addSubnet(address, prefix, type));
    return list;
}

const blockedIPv4 = createList(BLOCKED_IPV4, "ipv4");
const publicIPv6 = createList(PUBLIC_IPV6, "ipv6");
const blockedIPv6 = createList(BLOCKED_IPV6, "ipv6");

// True only for addresses on the public internet. Anything unknown is blocked.
function isPublicAddress(address) {
    const family = net.isIP(address);

    if (family === 4) return !blockedIPv4.check(address, "ipv4");

    // A zone such as "%eth0" only makes sense on the local network.
    if (family !== 6 || address.includes("%")) return false;

    // The URL parser turns every spelling into the same short form.
    const shortForm = new URL(`http://[${address}]`).hostname.slice(1, -1);

    return publicIPv6.check(address, "ipv6") &&
        !blockedIPv6.check(address, "ipv6") &&
        !ISATAP.test(shortForm);
}

module.exports = { isPublicAddress };
