// src/components/sidebar/__tests__/Sidebar.test.tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, beforeEach } from "vitest";
import { Sidebar } from "../Sidebar";
import { useUIStore } from "@/stores/ui-store";

describe("Sidebar", () => {
  beforeEach(() => {
    useUIStore.setState(useUIStore.getInitialState());
  });

  it("renders icon rail with 4 tab buttons", () => {
    render(<Sidebar />);
    expect(screen.getAllByRole("tab")).toHaveLength(4);
  });

  it("switches tabs on click", async () => {
    render(<Sidebar />);
    const user = userEvent.setup();
    const tabs = screen.getAllByRole("tab");
    await user.click(tabs[1]); // Context tab
    expect(useUIStore.getState().sidebarTab).toBe("context");
  });

  it("collapses and expands", async () => {
    render(<Sidebar />);
    const user = userEvent.setup();
    const toggle = screen.getByRole("button", { name: /toggle sidebar/i });
    await user.click(toggle);
    expect(useUIStore.getState().sidebarExpanded).toBe(false);
  });
});
