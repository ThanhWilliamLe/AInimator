import { render, screen } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import App from "./App";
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

describe("App", () => {
  beforeEach(() => {
    useProjectStore.setState(useProjectStore.getInitialState());
  });

  it("renders welcome screen when no project is loaded", () => {
    render(<App />);
    // No project → show project start buttons
    expect(screen.getAllByText(/ainimator/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /new project/i })).toBeInTheDocument();
  });

  it("renders app shell when project with skeleton is loaded", () => {
    useProjectStore.setState({
      projectName: "Test Project",
      skeleton: {
        name: "Test",
        boneCount: 0,
        type: "humanoid",
        bones: [],
        boneMapping: {},
        validPaths: [],
      },
    });
    render(<App />);
    expect(screen.getByText("AInimator")).toBeInTheDocument();
  });
});
