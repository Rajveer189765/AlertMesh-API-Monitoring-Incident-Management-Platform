import axios from "axios";

// The access token and everything that changes it. The refresh token is in an
// HTTP-only cookie, which all tabs share and which scripts cannot read.

export const API_URL =
    import.meta.env.VITE_API_URL || "http://localhost:5000/api";

const LOCK_NAME = "alertmesh-auth";

// A refresh without an answer must not hold the lock of all tabs forever.
const REFRESH_TIMEOUT_MS = 15000;

let accessToken = null;

// Changes with every login and logout. Answers to requests from before that
// change are ignored.
let session = 0;
let signedOut = false;
let refreshing = null;

const post = (path, data = {}, options = {}) => axios.post(
    `${API_URL}/auth/${path}`, data, { withCredentials: true, ...options }
);

export const setAccessToken = (token) => {
    accessToken = token;
};

export const getAccessToken = () => accessToken;

export const getSession = () => session;

export const endSession = () => {
    session += 1;
    signedOut = true;
    accessToken = null;
};

// One tab at a time, because every refresh replaces the shared cookie.
// Without Web Locks (old browsers, or HTTP on another host than localhost)
// only this tab can be coordinated; see refreshWithoutLocks for the others.
const withAuthLock = async (task) => {
    if (navigator.locks) return navigator.locks.request(LOCK_NAME, task);

    await refreshing?.catch(() => {});
    return task();
};

const requestRefresh = async (startedIn) => {
    // Signed out while waiting for the lock.
    if (session !== startedIn) throw new Error("The session has ended");

    const response = await post("refresh", {}, { timeout: REFRESH_TIMEOUT_MS });
    return response.data.accessToken;
};

// The server accepts each refresh token once. If another tab was faster, this
// tab gets a 401, although the browser receives a new cookie a moment later.
// So only repeated 401 responses mean that the token is invalid.
const refreshWithoutLocks = async (startedIn) => {
    for (let retries = 2; ; retries -= 1) {
        try {
            return await requestRefresh(startedIn);
        } catch (error) {
            if (error.response?.status !== 401 || retries === 0) throw error;
        }

        // Random, so that several waiting tabs do not collide again.
        await new Promise((resolve) => setTimeout(resolve, 200 + Math.random() * 600));
    }
};

const refresh = async () => {
    const startedIn = session;

    try {
        const token = navigator.locks
            ? await withAuthLock(() => requestRefresh(startedIn))
            : await refreshWithoutLocks(startedIn);

        if (session !== startedIn) throw new Error("The session has ended");

        accessToken = token;
        return token;
    } catch (error) {
        // Only a 401 says that the session is over. After a network error, 429
        // or 500 it may still be valid.
        if (error.response?.status === 401 && session === startedIn) {
            endSession();
            window.dispatchEvent(new Event("auth:expired"));
        }

        throw error;
    }
};

// The only way to refresh. Simultaneous callers in this tab share one request.
export const refreshSession = () => {
    if (signedOut) return Promise.reject(new Error("The session has ended"));

    refreshing ??= refresh().finally(() => {
        refreshing = null;
    });

    return refreshing;
};

// Waits for a running refresh, whose late cookie would replace the new one.
export const signIn = (email, password) => withAuthLock(async () => {
    const response = await post("login", { email, password });

    session += 1;
    signedOut = false;
    accessToken = response.data.accessToken;

    return response.data.user;
});

// Does not wait for a running refresh: this tab ignores its result, and the
// server also revokes the token that the refresh created.
export const signOut = async () => {
    endSession();
    await post("logout");
};
