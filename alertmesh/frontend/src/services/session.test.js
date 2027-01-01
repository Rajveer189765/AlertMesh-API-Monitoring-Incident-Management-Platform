import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createServer, installWebLocks, openTab, removeWebLocks } from "../test/browser";

// expired counts "auth:expired" events of all tabs: they share this window.
let server;
let expired;

beforeEach(() => {
    server = createServer();
    expired = vi.fn();
    window.addEventListener("auth:expired", expired);
});

afterEach(() => {
    window.removeEventListener("auth:expired", expired);
    removeWebLocks();
});

const openTabs = async (count) => {
    const tabs = [];
    for (let index = 0; index < count; index += 1) tabs.push(await openTab(server.adapter));
    return tabs;
};

describe("within one tab", () => {
    beforeEach(() => {
        installWebLocks();
    });

    it("session restoration and 401 responses share one refresh", async () => {
        const [tab] = await openTabs(1);

        const results = await Promise.all([
            tab.refreshSession(), tab.refreshSession(),
            tab.api.get("/projects"), tab.api.get("/monitors")
        ]);

        expect(server.calls.refresh).toBe(1);
        expect(results[2].status).toBe(200);
        expect(results[3].status).toBe(200);
    });

    it("a late 401 for an old token uses the new token, without a refresh", async () => {
        const [tab] = await openTabs(1);
        tab.setAccessToken("old");
        const late = tab.api.get("/late");
        await tab.refreshSession();

        expect((await late).status).toBe(200);
        expect(server.calls.refresh).toBe(1);
    });

    it("the refresh token is never put in web storage", async () => {
        const write = vi.spyOn(Storage.prototype, "setItem");
        const [tab] = await openTabs(1);
        await tab.refreshSession();

        expect(tab.getAccessToken()).toBe("access-1");
        expect(write).not.toHaveBeenCalled();
    });
});

describe.each([["with Web Locks", true], ["without Web Locks", false]])(
    "several tabs %s", (_name, locks) => {
        let request;

        beforeEach(() => {
            if (locks) request = installWebLocks();
        });

        it("all tabs stay signed in when they refresh at once", async () => {
            const tabs = await openTabs(3);

            const responses = await Promise.all(tabs.map((tab) => tab.api.get("/projects")
                // Each refresh replaces the access token of this simple server.
                .catch((error) => error.response)));

            expect(responses).toHaveLength(3);
            expect(tabs.every((tab) => tab.getAccessToken() !== null)).toBe(true);
            expect(expired).not.toHaveBeenCalled();

            if (locks) {
                expect(request).toHaveBeenCalledTimes(3);
                expect(server.rejectedRefreshes, "no token was sent twice").toBe(0);
            } else {
                expect(server.rejectedRefreshes, "the race did happen").toBeGreaterThan(0);
            }
        });

        it("a refresh token that is really invalid signs the user out", async () => {
            server.cookie = "stolen-or-expired";
            const [tab] = await openTabs(1);
            tab.setAccessToken("old");

            await expect(tab.api.get("/projects")).rejects.toThrow("HTTP 401");

            expect(tab.getAccessToken()).toBeNull();
            expect(expired).toHaveBeenCalledOnce();
            expect(server.calls.refresh).toBe(locks ? 1 : 3);
        });

        it("after a logout in one tab, another tab cannot refresh", async () => {
            const [first, second] = await openTabs(2);
            await first.refreshSession();
            second.setAccessToken("old");

            await first.signOut();

            await expect(second.refreshSession()).rejects.toThrow("HTTP 401");
            expect(second.getAccessToken()).toBeNull();
        });
    }
);

describe.each([
    ["HTTP 429", 429], ["HTTP 500", 500], ["HTTP 503", 503], ["Network Error", 0]
])("%s during a refresh", (message, status) => {
    it.each([["with", true], ["without", false]])("keeps the session, %s Web Locks", async (_name, locks) => {
        if (locks) installWebLocks();
        const [tab] = await openTabs(1);
        tab.setAccessToken("old");
        server.failWith = status;

        await expect(tab.api.get("/projects")).rejects.toThrow(message);

        expect(tab.getAccessToken()).toBe("old");
        expect(expired).not.toHaveBeenCalled();
        expect(server.calls.refresh).toBe(1);

        // Works again as soon as the server does.
        server.failWith = null;
        expect((await tab.api.get("/projects")).status).toBe(200);
    });
});

describe.each([["with", true], ["without", false]])("logout %s Web Locks", (_name, locks) => {
    beforeEach(() => {
        if (locks) installWebLocks();
    });

    it("wins over a refresh that is answered later", async () => {
        const [tab] = await openTabs(1);
        let answer;
        server.beforeRefreshAnswer = () => new Promise((resolve) => { answer = resolve; });
        const refresh = tab.refreshSession().catch((error) => error);
        await vi.waitFor(() => expect(answer).toBeTypeOf("function"));

        const signedOut = tab.signOut();
        expect(tab.getAccessToken()).toBeNull();
        // Sent at once: the tab could be closed before the refresh is answered.
        await vi.waitFor(() => expect(server.calls.logout).toBe(1));
        await signedOut;
        answer();

        expect(await refresh).toBeInstanceOf(Error);
        expect(tab.getAccessToken()).toBeNull();
        await expect(tab.refreshSession()).rejects.toThrow();
        expect(server.calls.refresh).toBe(1);
    });

    it("a request that fails after it does not start a refresh", async () => {
        const [tab] = await openTabs(1);
        tab.setAccessToken("old");
        const request = tab.api.get("/projects").catch((error) => error);
        await new Promise((resolve) => setTimeout(resolve)); // Sent, not answered
        await tab.signOut();

        expect((await request).response.status).toBe(401);
        expect(server.calls.refresh).toBe(0);
    });

    it("a new login waits for an old refresh, so its cookie is kept", async () => {
        const [tab] = await openTabs(1);
        let answer;
        server.beforeRefreshAnswer = () => new Promise((resolve) => { answer = resolve; });
        const refresh = tab.refreshSession().catch((error) => error);
        await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
        await tab.signOut();

        const login = tab.signIn("user@example.com", "password");
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(server.calls.login).toBe(0);
        answer();
        await refresh;

        expect((await login).name).toBe("New user");
        expect(server.cookie).toBe(server.valid);
        expect((await tab.api.get("/projects")).status).toBe(200);
    });
});
