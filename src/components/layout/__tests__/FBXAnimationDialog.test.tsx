import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { FBXAnimationDialog } from "../FBXAnimationDialog";

// Create mock AnimationClip objects (only name and duration are used by the dialog)
function mockClip(name: string, duration: number) {
  return { name, duration } as unknown as import("three").AnimationClip;
}

describe("FBXAnimationDialog", () => {
  const twoClips = [mockClip("Walk", 1.2), mockClip("Run", 0.8)];

  it("renders all animation clips", () => {
    render(
      <FBXAnimationDialog
        animations={twoClips}
        onImportSelected={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText("Walk")).toBeInTheDocument();
    expect(screen.getByText("Run")).toBeInTheDocument();
    expect(screen.getByText(/2 animation clips/)).toBeInTheDocument();
  });

  it("first clip is selected by default", () => {
    render(
      <FBXAnimationDialog
        animations={twoClips}
        onImportSelected={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    expect(options[1]).toHaveAttribute("aria-selected", "false");
  });

  it("can toggle clip selection", () => {
    render(
      <FBXAnimationDialog
        animations={twoClips}
        onImportSelected={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const options = screen.getAllByRole("option");

    // Select second clip
    fireEvent.click(options[1]);
    expect(options[1]).toHaveAttribute("aria-selected", "true");

    // Deselect first clip
    fireEvent.click(options[0]);
    expect(options[0]).toHaveAttribute("aria-selected", "false");
  });

  it("Import Selected calls onImportSelected with selected clips", () => {
    const onImport = vi.fn();
    render(
      <FBXAnimationDialog
        animations={twoClips}
        onImportSelected={onImport}
        onCancel={vi.fn()}
      />,
    );

    // Click "Import Selected" — first clip is selected by default
    fireEvent.click(screen.getByText(/Import Selected/));
    expect(onImport).toHaveBeenCalledWith([twoClips[0]]);
  });

  it("Import All calls onImportSelected with all clips", () => {
    const onImport = vi.fn();
    render(
      <FBXAnimationDialog
        animations={twoClips}
        onImportSelected={onImport}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText("Import All"));
    expect(onImport).toHaveBeenCalledWith(twoClips);
  });

  it("Cancel calls onCancel", () => {
    const onCancel = vi.fn();
    render(
      <FBXAnimationDialog
        animations={twoClips}
        onImportSelected={vi.fn()}
        onCancel={onCancel}
      />,
    );

    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalled();
  });

  it("close button calls onCancel", () => {
    const onCancel = vi.fn();
    render(
      <FBXAnimationDialog
        animations={twoClips}
        onImportSelected={vi.fn()}
        onCancel={onCancel}
      />,
    );

    fireEvent.click(screen.getByLabelText("Close"));
    expect(onCancel).toHaveBeenCalled();
  });

  it("shows durations", () => {
    render(
      <FBXAnimationDialog
        animations={twoClips}
        onImportSelected={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText("1.2s")).toBeInTheDocument();
    expect(screen.getByText("0.8s")).toBeInTheDocument();
  });

  it("disables Import Selected when nothing is selected", () => {
    render(
      <FBXAnimationDialog
        animations={twoClips}
        onImportSelected={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    // Deselect the default first clip
    const options = screen.getAllByRole("option");
    fireEvent.click(options[0]);

    const importBtn = screen.getByText(/Import Selected/);
    expect(importBtn).toBeDisabled();
  });

  it("handles single animation clip label correctly", () => {
    const oneClip = [mockClip("Idle", 2.5)];
    render(
      <FBXAnimationDialog
        animations={oneClip}
        onImportSelected={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText(/1 animation clip:/)).toBeInTheDocument();
  });
});
