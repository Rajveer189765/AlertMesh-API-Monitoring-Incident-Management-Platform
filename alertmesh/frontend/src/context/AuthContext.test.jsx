import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import axios from "axios";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createServer, installWebLocks, removeWebLocks } from "../test/browser";

let server;
let auth;

// A reload starts with new modules: nothing is kept in memory.
const loadPage = async () => {
    vi.resetModules();
    vi.doMock("axios", () => ({ default: axios, ...axios }));
    axios.defaults.adapter = server.adapter;

    const { AuthProvider, useAuth } = await import("./AuthContext");
    const { default: ProtectedRoute } = await import("../components/layout/ProtectedRoute");

    const Page = () => {
        auth = useAuth();
        return <button onClick={() => auth.logout()}>{auth.user.name}</button>;
    };
    const LoginPage = () => {
        auth = useAuth();
        return <p>Login page</p>;
    };

    render(
        <StrictMode>
            <MemoryRouter initialEntries={["/"]}>
                <AuthProvider>
                    <Routes>
                        <Route path="/login" element={<LoginPage />} />
                        <Route element={<ProtectedRoute />}>
                            <Route path="/" element={<Page />} />
                        </Route>
                    </Routes>
                </AuthProvider>
            </MemoryRouter>
        </StrictMode>
    );
};

const advance = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("session restoration under React StrictMode", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        installWebLocks();
        server = createServer();
    });

    afterEach(() => {
        cleanup();
        removeWebLocks();
        vi.doUnmock("axios");
        vi.useRealTimers();
    });

    it("a reload keeps the user signed in, with one refresh", async () => {
        await loadPage();
        await advance(100);

        expect(screen.getByText("Test User")).toBeTruthy();
        expect(server.calls.refresh).toBe(1);

        cleanup();
        await loadPage();
        await advance(100);

        expect(screen.getByText("Test User")).toBeTruthy();
        expect(server.calls.refresh).toBe(2);
    });

    it("an invalid refresh token leads to the login page", async () => {
        server.cookie = null;
        await loadPage();
        await advance(100);

        expect(screen.getByText("Login page")).toBeTruthy();
        expect(server.calls.refresh).toBe(1);
    });

    it.each([0, 429, 500])("status %i: waits and restores the session later", async (status) => {
        server.failWith = status;
        await loadPage();
        await advance(100);

        expect(screen.queryByText("Login page")).toBeNull();
        expect(screen.getByText(/Cannot reach AlertMesh/)).toBeTruthy();

        // Fewer tries than the 10 per minute that the API allows.
        await advance(60000);
        expect(server.calls.refresh).toBeLessThan(8);

        server.failWith = null;
        await advance(11000);
        expect(screen.getByText("Test User")).toBeTruthy();
    });

    it("logout shows the login page and the user stays signed out", async () => {
        await loadPage();
        await advance(100);
        fireEvent.click(screen.getByText("Test User"));
        await advance(100);

        expect(screen.getByText("Login page")).toBeTruthy();
        expect(server.calls.logout).toBe(1);

        cleanup();
        await loadPage();
        await advance(100);
        expect(screen.getByText("Login page")).toBeTruthy();
    });

    it("shows the login page when another tab signed in as someone else", async () => {
        await loadPage();
        await advance(100);
        const { default: api } = await import("../services/api");

        // The cookie and its session now belong to the other user.
        server.userId = "user-2";
        server.accessToken = "replaced";
        let result;
        await act(async () => {
            const request = api.get("/projects").catch((error) => error);
            await vi.advanceTimersByTimeAsync(100);
            result = await request;
        });

        expect(result.message).toMatch("another user");
        expect(screen.getByText("Login page")).toBeTruthy();

        // A reload starts as the user who is signed in now.
        cleanup();
        await loadPage();
        await advance(100);
        expect(screen.getByText("Other User")).toBeTruthy();
    });

    it("a logout that fails still ends the session in this tab", async () => {
        await loadPage();
        await advance(100);
        const { adapter } = server;
        server.adapter = adapter;
        axios.defaults.adapter = () => Promise.reject(new Error("offline"));
        const { default: api } = await import("../services/api");
        api.defaults.adapter = axios.defaults.adapter;

        let result;
        await act(async () => { result = await auth.logout().catch((error) => error); });

        expect(result.message).toBe("offline");
        expect(screen.getByText("Login page")).toBeTruthy();
    });
});
