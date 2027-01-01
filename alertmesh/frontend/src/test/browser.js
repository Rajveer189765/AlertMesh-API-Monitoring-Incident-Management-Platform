import { AxiosError } from "axios";
import { vi } from "vitest";

// Replaces the network layer only; the real interceptors still run.
// A status of 0 means that no answer arrived.
export const respond = (config, status, data = {}) => {
    if (status === 0) {
        return Promise.reject(new AxiosError("Network Error", "ERR_NETWORK", config));
    }

    const response = { config, status, data, headers: {}, statusText: "" };

    return status < 400
        ? Promise.resolve(response)
        : Promise.reject(
            new AxiosError(`HTTP ${status}`, undefined, config, null, response)
        );
};

// jsdom has no Web Locks. Like in a browser, all tabs share these, and a lock
// is given to one holder at a time, in the order of the requests.
export const installWebLocks = () => {
    const queues = new Map();

    const request = vi.fn((name, callback) => {
        const previous = queues.get(name) ?? Promise.resolve();
        const result = previous.then(() => callback({ name }));
        queues.set(name, result.catch(() => {}));
        return result;
    });

    Object.defineProperty(navigator, "locks", { value: { request }, configurable: true });
    return request;
};

export const removeWebLocks = () => delete navigator.locks;

// A tab has its own copy of all modules, so nothing in memory is shared.
export const openTab = async (adapter) => {
    vi.resetModules();
    const { default: axios } = await import("axios");
    const { default: api } = await import("../services/api");
    const session = await import("../services/session");

    // The refresh request uses the global axios instance.
    axios.defaults.adapter = adapter;
    api.defaults.adapter = adapter;

    return { api, ...session };
};

// Behaves like the API: a refresh token works once, and the cookie belongs to
// the browser, not to a tab. Answers arrive later than they were decided.
export const createServer = () => {
    const server = {
        cookie: "refresh-0",
        valid: "refresh-0",
        accessToken: null,
        calls: { refresh: 0, login: 0, logout: 0 },
        rejectedRefreshes: 0,
        failWith: null,
        beforeRefreshAnswer: null,
        delay: 5
    };
    let count = 0;
    const wait = () => new Promise((resolve) => setTimeout(resolve, server.delay));

    const signIn = () => {
        count += 1;
        server.valid = `refresh-${count}`;
        server.accessToken = `access-${count}`;
        return { refresh: server.valid, accessToken: server.accessToken };
    };

    server.adapter = async (config) => {
        const { url } = config;

        if (url.includes("/auth/refresh")) {
            server.calls.refresh += 1;
            if (server.failWith !== null) return respond(config, server.failWith);

            const ok = server.cookie !== null && server.cookie === server.valid;
            const tokens = ok && signIn();
            if (!ok) server.rejectedRefreshes += 1;
            await wait();
            await server.beforeRefreshAnswer?.();
            if (!ok) return respond(config, 401);
            server.cookie = tokens.refresh;
            return respond(config, 200, { accessToken: tokens.accessToken });
        }

        if (url.includes("/auth/login")) {
            server.calls.login += 1;
            const tokens = signIn();
            await wait();
            server.cookie = tokens.refresh;
            return respond(config, 200, {
                accessToken: tokens.accessToken, user: { name: "New user" }
            });
        }

        if (url.includes("/auth/logout")) {
            server.calls.logout += 1;
            server.valid = null;
            server.accessToken = null;
            await wait();
            server.cookie = null;
            return respond(config, 200);
        }

        await wait();
        const sent = config.headers.Authorization;
        return server.accessToken && sent === `Bearer ${server.accessToken}`
            ? respond(config, 200, { user: { name: "Test User" } })
            : respond(config, 401);
    };

    return server;
};
