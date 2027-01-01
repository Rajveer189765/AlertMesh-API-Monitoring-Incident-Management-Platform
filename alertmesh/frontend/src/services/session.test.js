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

        expect(tab.getAccessToken()).toBe(server.accessToken);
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

// All tabs share the cookie, so a login in one tab changes whom the others get
// when they refresh.
describe.each([["with", true], ["without", false]])("account change %s Web Locks", (_name, locks) => {
    beforeEach(() => {
        if (locks) installWebLocks();
    });

    it.each([["after a logout", true], ["without a logout", false]])(
        "%s: the tab of the old user signs out and never acts as the new one",
        async (_case, logout) => {
            const [first, second] = await openTabs(2);
            await first.refreshSession();
            await second.refreshSession();
            const ownToken = second.getAccessToken();

            if (logout) await first.signOut();
            await first.signIn("other@example.com", "password");

            await expect(second.api.get("/projects")).rejects.toThrow("another user");

            expect(second.getAccessToken()).toBeNull();
            expect(expired).toHaveBeenCalledOnce();
            expect(server.sentTokens).toEqual([`Bearer ${ownToken}`]);

            // Signed out for good, until someone signs in here.
            const { refresh } = server.calls;
            await expect(second.refreshSession()).rejects.toThrow();
            expect(server.calls.refresh).toBe(refresh);

            // The new user is not affected.
            expect((await first.api.get("/projects")).data.user.name).toBe("Other User");
            expect(expired).toHaveBeenCalledOnce();
        }
    );

    it("the same user can sign out and in again without disturbing other tabs", async () => {
        const [first, second] = await openTabs(2);
        await first.refreshSession();
        await second.refreshSession();

        await first.signOut();
        await first.signIn("user@example.com", "password");

        expect((await second.api.get("/projects")).status).toBe(200);
        expect(expired).not.toHaveBeenCalled();
    });

    it("the old tab can sign in again, as anyone", async () => {
        const [first, second] = await openTabs(2);
        await second.refreshSession();
        await first.signIn("other@example.com", "password");
        await expect(second.refreshSession()).rejects.toThrow("another user");

        await second.signIn("other@example.com", "password");
        await second.refreshSession();

        expect((await second.api.get("/projects")).data.user.name).toBe("Other User");
    });

    it("a token that does not say whose it is ends the session", async () => {
        const [tab] = await openTabs(1);
        await tab.refreshSession();
        const { adapter } = server;
        const { default: axios } = await import("axios");
        axios.defaults.adapter = async (config) => {
            const response = await adapter(config);
            return { ...response, data: { accessToken: "unreadable" } };
        };

        await expect(tab.refreshSession()).rejects.toThrow("another user");
        expect(tab.getAccessToken()).toBeNull();
    });
});

describe.each([["with", true], ["without", false]])("a login without an answer, %s Web Locks", (_name, locks) => {
    let answer;

    beforeEach(() => {
        vi.useFakeTimers();
        if (locks) installWebLocks();
        server.beforeLoginAnswer = () => new Promise((resolve) => { answer = resolve; });
    });

    afterEach(() => vi.useRealTimers());

    const settle = async (promise, ms) => {
        const result = promise.catch((error) => error);
        await vi.advanceTimersByTimeAsync(ms);
        return result;
    };

    it("ends after 15 seconds and lets the other tabs refresh", async () => {
        const [first, second] = await openTabs(2);
        const login = first.signIn("user@example.com", "password").catch((error) => error);
        await vi.advanceTimersByTimeAsync(14000);

        if (locks) {
            second.refreshSession().catch(() => {});
            await vi.advanceTimersByTimeAsync(100);
            expect(server.calls.refresh, "waits for the login").toBe(0);
        }

        expect((await settle(login, 2000)).code).toBe("ECONNABORTED");
        expect(first.getAccessToken()).toBeNull();

        second.refreshSession().catch(() => {});
        await vi.advanceTimersByTimeAsync(100);
        expect(server.calls.refresh).toBeGreaterThan(0);
    });

    it("ignores the late answer, and a second login works", async () => {
        const [tab] = await openTabs(1);
        await settle(tab.signIn("user@example.com", "password"), 16000);

        answer();
        await vi.advanceTimersByTimeAsync(100);
        expect(tab.getAccessToken()).toBeNull();

        server.beforeLoginAnswer = null;
        const user = await settle(tab.signIn("user@example.com", "password"), 100);
        expect(user.name).toBe("New user");
        expect((await settle(tab.api.get("/projects"), 100)).status).toBe(200);
    });

    it("a late cookie of another user cannot take over a newer login", async () => {
        const [tab] = await openTabs(1);
        await settle(tab.signIn("other@example.com", "password"), 16000);
        const lateAnswer = answer;

        server.beforeLoginAnswer = null;
        await settle(tab.signIn("user@example.com", "password"), 100);

        // The browser stores the cookie of the first login after all.
        server.userId = "user-2";
        lateAnswer();
        await vi.advanceTimersByTimeAsync(100);
        server.valid = server.cookie;

        const error = await settle(tab.refreshSession(), 100);
        expect(error.message).toMatch("another user");
        expect(tab.getAccessToken()).toBeNull();
    });

    it("a refresh in the same tab waits for the login", async () => {
        const [tab] = await openTabs(1);
        const login = tab.signIn("user@example.com", "password");
        await vi.advanceTimersByTimeAsync(100);
        const refresh = tab.refreshSession().catch((error) => error);
        await vi.advanceTimersByTimeAsync(100);
        expect(server.calls.refresh).toBe(0);

        answer();
        await vi.advanceTimersByTimeAsync(100);

        expect((await login).name).toBe("New user");
        // It was asked for before the login, which has replaced the session.
        expect(await refresh).toBeInstanceOf(Error);
        expect(server.calls.refresh).toBe(0);
        expect(tab.getAccessToken()).toBe(server.accessToken);
        expect(expired).not.toHaveBeenCalled();
    });
});
