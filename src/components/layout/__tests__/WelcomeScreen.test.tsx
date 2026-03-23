import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { WelcomeScreen } from "../WelcomeScreen";
import { useProjectStore } from "@/stores/project-store";

// Mock the FBX loader
vi.mock("@/lib/fbx/loader", () => ({
  loadFBX: vi.fn(),
}));

// Mock FBX import helpers so tests don't depend on Tauri fs availability
vi.mock("@/lib/fbx/import-helpers", () => ({
  loadFBXFromPath: vi.fn().mockRejectedValue(new Error("Could not read file from disk")),
  finalizeFBXImport: vi.fn(),
}));

// Mock project-lifecycle imports
vi.mock("@/lib/ipc/project-lifecycle", () => ({
  createProject: vi.fn(),
  openProject: vi.fn(),
  importAnimFile: vi.fn(),
  importSkeleton: vi.fn().mockResolvedValue("skel-123"),
}));

describe("WelcomeScreen", () => {
  beforeEach(() => {
    useProjectStore.setState(useProjectStore.getInitialState());
    vi.clearAllMocks();
  });

  it("shows project start buttons when no project loaded", () => {
    render(<WelcomeScreen />);
    expect(screen.getAllByText(/ainimator/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /new project/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /open project/i })).toBeInTheDocument();
  });

  it("shows drop zone when project loaded but no skeleton", () => {
    useProjectStore.setState({ projectName: "Test Project", skeleton: null });
    render(<WelcomeScreen />);
    expect(screen.getByText(/drop a rigged model/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /browse/i })).toBeInTheDocument();
  });

  it("shows error for unsupported file type on drop", async () => {
    useProjectStore.setState({ projectName: "Test", skeleton: null });
    render(<WelcomeScreen />);

    const dropZone = screen.getByText(/drop a rigged model/i).closest("div")!;

    // Simulate drag/drop with .txt file that has a path
    const file = new File(["test"], "test.txt", { type: "text/plain" });
    Object.defineProperty(file, "path", { value: "/path/to/test.txt" });

    const dataTransfer = { files: [file] };
    fireEvent.drop(dropZone, { dataTransfer });

    await waitFor(() => {
      expect(screen.getByText(/unsupported file type/i)).toBeInTheDocument();
    });
  });

  it("calls importAnimFile for .anim files on drop", async () => {
    const { importAnimFile } = await import("@/lib/ipc/project-lifecycle");
    (importAnimFile as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

    useProjectStore.setState({ projectName: "Test", skeleton: null });
    render(<WelcomeScreen />);

    const dropZone = screen.getByText(/drop a rigged model/i).closest("div")!;
    const file = new File(["test"], "walk.anim");
    Object.defineProperty(file, "path", { value: "/path/to/walk.anim" });

    fireEvent.drop(dropZone, { dataTransfer: { files: [file] } });

    await waitFor(() => {
      expect(importAnimFile).toHaveBeenCalledWith("/path/to/walk.anim");
    });
  });

  it("shows error when FBX import fails (e.g. Tauri fs unavailable)", async () => {
    useProjectStore.setState({ projectName: "Test", skeleton: null });
    render(<WelcomeScreen />);

    const dropZone = screen.getByText(/drop a rigged model/i).closest("div")!;
    const file = new File(["test"], "character.fbx");
    Object.defineProperty(file, "path", { value: "/path/to/character.fbx" });

    fireEvent.drop(dropZone, { dataTransfer: { files: [file] } });

    // In test env, readFileFromPath fails (no Tauri fs plugin) → error surfaces
    await waitFor(() => {
      expect(screen.getByText(/could not read file|error/i)).toBeInTheDocument();
    });
  });
});
