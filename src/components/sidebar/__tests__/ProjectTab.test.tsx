// src/components/sidebar/__tests__/ProjectTab.test.tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { ProjectTab } from "../ProjectTab";
import { useProjectStore } from "@/stores/project-store";
import { useConversationStore } from "@/stores/conversation-store";
import { clipWalk } from "@/test/fixtures/clip-walk";
import { skeletonHumanoid } from "@/test/fixtures/skeleton-humanoid";
import { registerMockHandler, clearMockHandlers } from "@/lib/ipc/invoke";

describe("ProjectTab", () => {
  beforeEach(() => {
    useProjectStore.setState(useProjectStore.getInitialState());
    useConversationStore.setState(useConversationStore.getInitialState());
    clearMockHandlers();
  });

  it("shows empty state when no model loaded", () => {
    render(<ProjectTab />);
    expect(screen.getByText(/no model loaded/i)).toBeInTheDocument();
  });

  it("shows model info when skeleton loaded", () => {
    useProjectStore.setState({ skeleton: skeletonHumanoid });
    render(<ProjectTab />);
    expect(screen.getByText("Warrior_Rig")).toBeInTheDocument();
    expect(screen.getByText(/5 bones/i)).toBeInTheDocument();
  });

  it("lists clips", () => {
    useProjectStore.setState({ clips: [clipWalk] });
    render(<ProjectTab />);
    expect(screen.getByText("walk-confident")).toBeInTheDocument();
  });

  it("selects clip on click", async () => {
    useProjectStore.setState({ clips: [clipWalk] });
    render(<ProjectTab />);
    const user = userEvent.setup();
    await user.click(screen.getByText("walk-confident"));
    expect(useProjectStore.getState().activeClipId).toBe(clipWalk.id);
  });

  it("shows Export All button when clips exist", () => {
    useProjectStore.setState({ clips: [clipWalk] });
    render(<ProjectTab />);
    expect(screen.getByText("Export All")).toBeInTheDocument();
  });

  it("hides Export All button when no clips", () => {
    render(<ProjectTab />);
    expect(screen.queryByText("Export All")).not.toBeInTheDocument();
  });

  it("shows export button on clip hover", () => {
    useProjectStore.setState({ clips: [clipWalk] });
    render(<ProjectTab />);
    const exportButtons = screen.getAllByTitle(/export.*to .anim/i);
    expect(exportButtons.length).toBe(1);
  });

  // --- Q-S1: Export button click interaction tests ---

  it("calls invoke('export_clips') with single clip ID when per-clip export button clicked", async () => {
    const exportSpy = vi.fn().mockResolvedValue({ exportedPaths: ["/out/walk.anim"] });
    registerMockHandler("export_clips", exportSpy);

    useProjectStore.setState({ clips: [clipWalk] });
    useConversationStore.getState().setActiveClipId(clipWalk.id);
    render(<ProjectTab />);

    const user = userEvent.setup();
    const exportBtn = screen.getByTitle(/export "walk-confident" to .anim/i);
    await user.click(exportBtn);

    expect(exportSpy).toHaveBeenCalledWith({
      clipIds: [clipWalk.id],
      targetDir: "",
      format: "anim",
    });
  });

  it("calls invoke('export_clips') with all clip IDs when Export All clicked", async () => {
    const secondClip = {
      ...clipWalk,
      id: "c_test2",
      name: "run-fast",
    };
    const exportSpy = vi.fn().mockResolvedValue({ exportedPaths: ["/a.anim", "/b.anim"] });
    registerMockHandler("export_clips", exportSpy);

    useProjectStore.setState({ clips: [clipWalk, secondClip] });
    useConversationStore.getState().setActiveClipId(clipWalk.id);
    render(<ProjectTab />);

    const user = userEvent.setup();
    await user.click(screen.getByText("Export All"));

    expect(exportSpy).toHaveBeenCalledWith({
      clipIds: [clipWalk.id, "c_test2"],
      targetDir: "",
      format: "anim",
    });
  });

  it("shows error message when export fails", async () => {
    registerMockHandler("export_clips", async () => {
      throw new Error("Disk full");
    });

    useProjectStore.setState({ clips: [clipWalk] });
    useConversationStore.getState().setActiveClipId(clipWalk.id);
    render(<ProjectTab />);

    const user = userEvent.setup();
    const exportBtn = screen.getByTitle(/export "walk-confident" to .anim/i);
    await user.click(exportBtn);

    // Error should be added to conversation store
    const msgs = useConversationStore.getState().messagesByClip[clipWalk.id] ?? [];
    const errorMsg = msgs.find((m) => m.type === "error");
    expect(errorMsg).toBeDefined();
    expect(errorMsg?.type === "error" && errorMsg.content).toContain("Disk full");
  });

  it("shows success status message when per-clip export succeeds", async () => {
    registerMockHandler("export_clips", async () => ({
      exportedPaths: ["/out/walk-confident.anim"],
    }));

    useProjectStore.setState({ clips: [clipWalk] });
    useConversationStore.getState().setActiveClipId(clipWalk.id);
    render(<ProjectTab />);

    const user = userEvent.setup();
    const exportBtn = screen.getByTitle(/export "walk-confident" to .anim/i);
    await user.click(exportBtn);

    const msgs = useConversationStore.getState().messagesByClip[clipWalk.id] ?? [];
    const statusMsg = msgs.find((m) => m.type === "system-status");
    expect(statusMsg).toBeDefined();
    expect(statusMsg?.type === "system-status" && statusMsg.content).toContain("walk-confident");
  });

  it("shows error when Export All fails", async () => {
    registerMockHandler("export_clips", async () => {
      throw new Error("Permission denied");
    });

    useProjectStore.setState({ clips: [clipWalk] });
    useConversationStore.getState().setActiveClipId(clipWalk.id);
    render(<ProjectTab />);

    const user = userEvent.setup();
    await user.click(screen.getByText("Export All"));

    const msgs = useConversationStore.getState().messagesByClip[clipWalk.id] ?? [];
    const errorMsg = msgs.find((m) => m.type === "error");
    expect(errorMsg).toBeDefined();
    expect(errorMsg?.type === "error" && errorMsg.content).toContain("Permission denied");
  });
});
