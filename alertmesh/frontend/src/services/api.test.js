import axios, { AxiosError } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import api, { getAccessToken, setAccessToken } from "./api";

// Replaces the network layer only; the real interceptors still run.
const respond = (config, status, data = {}) => {
    const response = { config, status, data, headers: {}, statusText: "" };

    return status < 400
        ? Promise.resolve(response)
        : Promise.reject(
            new AxiosError(`HTTP ${status}`, undefined, config, null, response)
        );
};

const originalAdapter = axios.defaults.adapter;

const useServer = (handler) => {
    const adapter = vi.fn(handler);
    api.defaults.adapter = adapter;
    // The refresh request uses the global axios instance.
    axios.defaults.adapter = adapter;
    return adapter;
};

const refreshCalls = (adapter) => adapter.mock.calls.filter(
    ([config]) => config.url.includes("/auth/refresh")
);

describe("api client", () => {
    beforeEach(() => setAccessToken("old-token"));

    afterEach(() => {
        setAccessToken(null);
        axios.defaults.adapter = originalAdapter;
    });

    // Accepts only the token that a refresh returns.
    const serverWithExpiredToken = (config) => {
        if (config.url.includes("/auth/refresh")) {
            return respond(config, 200, { accessToken: "new-token" });
        }

        return config.headers.Authorization === "Bearer new-token"
            ? respond(config, 200, { ok: true })
            : respond(config, 401);
    };

    it("sends the access token", async () => {
        const adapter = useServer((config) => respond(config, 200));

        await api.get("/projects");

        expect(adapter.mock.calls[0][0].headers.Authorization)
            .toBe("Bearer old-token");
    });

    it("refreshes once and retries after a 401", async () => {
        const adapter = useServer(serverWithExpiredToken);

        const response = await api.get("/projects");

        expect(response.data).toEqual({ ok: true });
        expect(getAccessToken()).toBe("new-token");
        expect(refreshCalls(adapter)).toHaveLength(1);
    });

    it("shares one refresh between simultaneous 401 responses", async () => {
        const adapter = useServer(serverWithExpiredToken);

        await Promise.all([
            api.get("/projects"),
            api.get("/monitors"),
            api.get("/incidents")
        ]);

        expect(refreshCalls(adapter)).toHaveLength(1);
    });

    it("reports an expired session when the refresh is rejected", async () => {
        const onExpired = vi.fn();
        window.addEventListener("auth:expired", onExpired, { once: true });
        useServer((config) => respond(config, 401));

        await expect(api.get("/projects")).rejects.toThrow("HTTP 401");

        expect(onExpired).toHaveBeenCalledOnce();
        expect(getAccessToken()).toBeNull();
    });

    it("does not refresh after a failed login", async () => {
        const adapter = useServer((config) => respond(config, 401));

        await expect(api.post("/auth/login", {})).rejects.toThrow("HTTP 401");

        expect(refreshCalls(adapter)).toHaveLength(0);
    });

    it.todo("Phase 1: a 429 or network error during refresh keeps the session");
});
