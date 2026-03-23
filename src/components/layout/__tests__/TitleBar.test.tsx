import { render, screen } from "@testing-library/react";
import { describe, it, expect, beforeEach } from "vitest";
import { TitleBar } from "../TitleBar";
import { useProjectStore } from "@/stores/project-store";
import { useSettingsStore } from "@/stores/settings-store";

describe("TitleBar", () => {
  beforeEach(() => {
    useProjectStore.setState(useProjectStore.getInitialState());
    useSettingsStore.setState(useSettingsStore.getInitialState());
  });

  it("shows app name", () => {
    render(<TitleBar />);
    expect(screen.getByText("AInimator")).toBeInTheDocument();
  });

  it("shows project name when project is loaded", () => {
    useProjectStore.setState({ projectName: "My Project" });
    render(<TitleBar />);
    expect(screen.getByText("My Project")).toBeInTheDocument();
  });

  it("shows backend badge", () => {
    render(<TitleBar />);
    expect(screen.getByText("Claude API")).toBeInTheDocument();
  });
});
