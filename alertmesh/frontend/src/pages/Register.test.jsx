import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import Register from "./Register";

vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ register: vi.fn() }) }));

afterEach(cleanup);

it("shows the maximum password length", () => {
    render(<MemoryRouter><Register /></MemoryRouter>);

    expect(screen.getByText(/At most 72 bytes/)).toBeTruthy();
    expect(screen.getByLabelText("Password").getAttribute("aria-describedby"))
        .toBe("password-requirements");
});
