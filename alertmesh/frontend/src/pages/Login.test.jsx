import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AxiosError } from "axios";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import Login from "./Login";

const login = vi.fn();
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ login }) }));

afterEach(cleanup);

const submit = () => {
    const { container } = render(<MemoryRouter><Login /></MemoryRouter>);
    fireEvent.submit(container.querySelector("form"));
    return container.querySelector("button[type=submit]");
};

it("says that the server did not answer, and allows another try", async () => {
    login.mockRejectedValue(new AxiosError("timeout of 15000ms exceeded", "ECONNABORTED"));
    const button = submit();

    expect(await screen.findByText("The server did not answer in time. Please try again.")).toBeTruthy();
    expect(button.disabled).toBe(false);
});

it("still shows the message of the API", async () => {
    login.mockRejectedValue({ response: { data: { message: "Invalid email or password" } } });
    submit();

    expect(await screen.findByText("Invalid email or password")).toBeTruthy();
});
