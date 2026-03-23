import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, beforeEach } from "vitest";
import { ViewportHeader } from "../ViewportHeader";
import { useUIStore } from "@/stores/ui-store";

describe("ViewportHeader", () => {
  beforeEach(() => {
    useUIStore.setState(useUIStore.getInitialState());
  });

  it("renders Preview and Compare tabs", () => {
    render(<ViewportHeader />);
    expect(screen.getByRole("tab", { name: /preview/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /compare/i })).toBeInTheDocument();
  });

  it("switches to compare mode", async () => {
    render(<ViewportHeader />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: /compare/i }));
    expect(useUIStore.getState().viewportMode).toBe("compare");
  });

  it("shows camera reset button", () => {
    render(<ViewportHeader />);
    expect(screen.getByRole("button", { name: /reset camera/i })).toBeInTheDocument();
  });
});
