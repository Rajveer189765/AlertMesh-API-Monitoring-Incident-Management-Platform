import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useAuth } from "../../context/AuthContext";
import ProtectedRoute from "./ProtectedRoute";

vi.mock("../../context/AuthContext", () => ({ useAuth: vi.fn() }));

const renderWith = (auth) => {
    vi.mocked(useAuth).mockReturnValue(auth);

    render(
        <MemoryRouter initialEntries={["/"]}>
            <Routes>
                <Route path="/login" element={<p>Login page</p>} />
                <Route element={<ProtectedRoute />}>
                    <Route path="/" element={<p>Private page</p>} />
                </Route>
            </Routes>
        </MemoryRouter>
    );
};

describe("ProtectedRoute", () => {
    afterEach(cleanup);

    it("waits while the session is being restored", () => {
        renderWith({ loading: true, isAuthenticated: false });

        expect(screen.getByText("Loading AlertMesh...")).toBeTruthy();
        expect(screen.queryByText("Login page")).toBeNull();
    });

    it("sends visitors to the login page", () => {
        renderWith({ loading: false, isAuthenticated: false });

        expect(screen.getByText("Login page")).toBeTruthy();
        expect(screen.queryByText("Private page")).toBeNull();
    });

    it("shows the page to signed-in users", () => {
        renderWith({ loading: false, isAuthenticated: true });

        expect(screen.getByText("Private page")).toBeTruthy();
    });

    it.todo("Phase 1: a StrictMode reload keeps the user signed in");
});
