// src/stores/__tests__/version-store.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { useVersionStore, selectUndo, selectSnapshots } from "../version-store";

const CLIP_ID = "c_test1";

describe("VersionStore", () => {
  beforeEach(() => {
    useVersionStore.setState(useVersionStore.getInitialState());
  });

  it("starts empty", () => {
    useVersionStore.getState().setActiveClipId(CLIP_ID);
    expect(selectUndo(useVersionStore.getState()).entries).toEqual([]);
    expect(selectSnapshots(useVersionStore.getState())).toEqual([]);
  });

  it("loads versions for a clip", () => {
    useVersionStore.getState().loadVersions(
      CLIP_ID,
      { entries: [{ index: 0, description: "test", timestamp: "2026-01-01T00:00:00Z" }], currentIndex: 0, undoDepth: 1, redoDepth: 0, maxSlots: 20 },
      [{ snapshotId: "n_test1", name: "snap1", parentSnapshotId: null, createdAt: "2026-01-01T00:00:00Z" }],
    );
    useVersionStore.getState().setActiveClipId(CLIP_ID);
    expect(selectUndo(useVersionStore.getState()).entries).toHaveLength(1);
    expect(selectSnapshots(useVersionStore.getState())).toHaveLength(1);
  });

  it("adds snapshot to clip", () => {
    useVersionStore.getState().setActiveClipId(CLIP_ID);
    useVersionStore.getState().addSnapshot(CLIP_ID, { snapshotId: "n_new", name: "new", parentSnapshotId: null, createdAt: "2026-01-01T00:00:00Z" });
    expect(selectSnapshots(useVersionStore.getState())).toHaveLength(1);
  });

  it("removes snapshot from clip", () => {
    useVersionStore.getState().addSnapshot(CLIP_ID, { snapshotId: "n_rm", name: "rm", parentSnapshotId: null, createdAt: "2026-01-01T00:00:00Z" });
    useVersionStore.getState().removeSnapshot(CLIP_ID, "n_rm");
    useVersionStore.getState().setActiveClipId(CLIP_ID);
    expect(selectSnapshots(useVersionStore.getState())).toHaveLength(0);
  });

  it("isolates data between clips", () => {
    useVersionStore.getState().addSnapshot(CLIP_ID, { snapshotId: "n_a", name: "a", parentSnapshotId: null, createdAt: "2026-01-01T00:00:00Z" });
    useVersionStore.getState().addSnapshot("c_other", { snapshotId: "n_b", name: "b", parentSnapshotId: null, createdAt: "2026-01-01T00:00:00Z" });
    useVersionStore.getState().setActiveClipId(CLIP_ID);
    expect(selectSnapshots(useVersionStore.getState())).toHaveLength(1);
    expect(selectSnapshots(useVersionStore.getState())[0].name).toBe("a");
  });
});
