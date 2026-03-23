import { render, screen } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { AppShell } from "../AppShell";
import { useProjectStore } from "@/stores/project-store";

// Mock components that depend on WebGL/Canvas (not available in jsdom)
vi.mock("@/components/viewport/Viewport", () => ({
  Viewport: () => <div>Viewport</div>,
}));

vi.mock("@/components/viewport/ViewportHeader", () => ({
  ViewportHeader: () => <div>ViewportHeader</div>,
}));

vi.mock("@/components/timeline/TimelineBar", () => ({
  TimelineBar: () => <div>Timeline</div>,
}));

describe("AppShell", () => {
  beforeEach(() => {
    useProjectStore.setState(useProjectStore.getInitialState());
  });

  it("renders the title bar", () => {
    render(<AppShell />);
    expect(screen.getByText("AInimator")).toBeInTheDocument();
  });

  it("renders sidebar", () => {
    render(<AppShell />);
    expect(screen.getByRole("complementary")).toBeInTheDocument();
  });
});
