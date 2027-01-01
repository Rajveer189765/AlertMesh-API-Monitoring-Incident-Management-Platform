import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import api from "../services/api";
import ProjectDetails from "./ProjectDetails";
import Projects from "./Projects";

vi.mock("../components/layout/Sidebar", () => ({ default: () => null }));
vi.mock("../components/layout/Navbar", () => ({ default: () => null }));

const project = {
    id: "p1", name: "Shop", description: "", timezone: "UTC", created_at: "2026-01-01"
};
const service = { id: "s1", project_id: "p1", name: "Payments" };
const monitor = {
    id: "m1", service_id: "s1", name: "Health", url: "https://example.com",
    method: "GET", enabled: true, current_status: "HEALTHY"
};

// The buttons follow docs/permissions.md. The API enforces the same rules.
describe.each([
    ["OWNER", { project: true, manage: true }],
    ["ADMIN", { project: false, manage: true }],
    ["MEMBER", { project: false, manage: false }]
])("%s", (role, allowed) => {
    beforeEach(() => {
        const ownProject = { ...project, user_role: role };
        const answers = {
            "/projects": { projects: [ownProject] },
            "/projects/p1": { project: ownProject },
            "/projects/p1/services": { services: [service] },
            "/monitors": { monitors: [monitor] }
        };
        vi.spyOn(api, "get").mockImplementation(async (url) => ({ data: answers[url] }));
    });

    afterEach(cleanup);

    const expectButtons = (names, visible) => names.forEach((name) => {
        expect(screen.queryAllByRole("button", { name }).length > 0, String(name)).toBe(visible);
    });

    it("project list shows the role and the allowed buttons", async () => {
        render(<MemoryRouter><Projects /></MemoryRouter>);
        await waitFor(() => screen.getByText("Shop"));

        expect(screen.getByText(role)).toBeTruthy();
        expectButtons(["Edit project", "Delete project"], allowed.project);
        expectButtons(["View Project"], true);
    });

    it("project page shows the allowed buttons", async () => {
        render(
            <MemoryRouter initialEntries={["/projects/p1"]}>
                <Routes><Route path="/projects/:projectId" element={<ProjectDetails />} /></Routes>
            </MemoryRouter>
        );
        await waitFor(() => screen.getByText("Health"));

        expectButtons([
            "Add Service", "Edit", "Delete",
            "Edit monitor", "Disable monitor", "Delete monitor"
        ], allowed.manage);
        // Every member may create monitors.
        expectButtons(["Add"], true);
    });
});
