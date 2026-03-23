// src/stores/__tests__/edge-cases.test.ts
// Q-L1: Edge case coverage expansion — 5 most impactful non-critical edge cases
// Covers: validation pipeline (empty clips, boundary values), version system
// (max snapshots, undo at empty), conversation store (messages without active clip)
import { describe, it, expect, beforeEach } from "vitest";
import { useConversationStore, selectMessages } from "../conversation-store";
import { useVersionStore, selectUndo, selectSnapshots } from "../version-store";
import { useProjectStore } from "../project-store";
// useContextStore not needed in current edge case tests
import { useAnimationStore } from "../animation-store";
import { useUIStore } from "../ui-store";
import { clipWalk } from "@/test/fixtures/clip-walk";
import type { AnimationClip } from "@/types/animation";
import type { UndoState } from "@/types/version";

// --- EC-A01: Empty curves array ---
describe("EC-A01: Empty curves array", () => {
  it("clip with empty curves array is structurally valid in JS", () => {
    const emptyClip: AnimationClip = {
      ...clipWalk,
      id: "c_empty",
      name: "empty-clip",
      curves: [],
    };
    // Can be added to project store without error
    useProjectStore.setState(useProjectStore.getInitialState());
    useProjectStore.getState().addClip(emptyClip);
    expect(useProjectStore.getState().clips).toHaveLength(1);
    expect(useProjectStore.getState().clips[0].curves).toEqual([]);
  });

  it("resetForClip handles empty clip (0 frames from 0-duration equivalent)", () => {
    useAnimationStore.setState(useAnimationStore.getInitialState());
    // An empty-curves clip still has a duration; frames = round(duration * fps)
    const totalFrames = Math.round(0.01 * 30); // min duration scenario
    useAnimationStore.getState().resetForClip(totalFrames, false);
    expect(useAnimationStore.getState().totalFrames).toBe(0); // round(0.3) = 0
    expect(useAnimationStore.getState().playing).toBe(false);
  });
});

// --- EC-A02: Single keyframe per curve ---
describe("EC-A02: Single keyframe per curve (static pose)", () => {
  it("single-keyframe clip can be stored and retrieved", () => {
    const poseClip: AnimationClip = {
      ...clipWalk,
      id: "c_pose",
      name: "t-pose",
      curves: [
        {
          bonePath: "Hips",
          property: "position",
          axis: "y",
          keyframes: [{ t: 0, v: 0.95, ti: 0, to: 0 }],
        },
      ],
    };
    useProjectStore.setState(useProjectStore.getInitialState());
    useProjectStore.getState().addClip(poseClip);
    const stored = useProjectStore.getState().clips[0];
    expect(stored.curves[0].keyframes).toHaveLength(1);
  });
});

// --- EC-V03: Maximum undo depth exceeded (ring buffer wrap) ---
describe("EC-V03: Maximum undo depth exceeded", () => {
  beforeEach(() => {
    useVersionStore.setState(useVersionStore.getInitialState());
  });

  it("loadVersions with maxSlots=20 reports correct limits", () => {
    const undoState: UndoState = {
      entries: Array.from({ length: 20 }, (_, i) => ({
        index: i,
        description: `edit-${i}`,
        timestamp: "2026-01-01T00:00:00Z",
      })),
      currentIndex: 19,
      undoDepth: 20,
      redoDepth: 0,
      maxSlots: 20,
    };
    useVersionStore.getState().loadVersions("c_v1", undoState, []);
    useVersionStore.getState().setActiveClipId("c_v1");
    const undo = selectUndo(useVersionStore.getState());
    expect(undo.entries).toHaveLength(20);
    expect(undo.maxSlots).toBe(20);
    expect(undo.undoDepth).toBe(20);
  });

  it("updateUndo can simulate ring buffer wrap (undoDepth capped at maxSlots)", () => {
    const undoState: UndoState = {
      entries: Array.from({ length: 20 }, (_, i) => ({
        index: i,
        description: `edit-${i}`,
        timestamp: "2026-01-01T00:00:00Z",
      })),
      currentIndex: 19,
      undoDepth: 20,
      redoDepth: 0,
      maxSlots: 20,
    };
    useVersionStore.getState().loadVersions("c_v1", undoState, []);

    // Simulate adding edit 21 (wraps, replaces oldest)
    useVersionStore.getState().updateUndo("c_v1", {
      currentIndex: 0, // wrapped
      undoDepth: 20, // still 20 max
      redoDepth: 0,
    });

    useVersionStore.getState().setActiveClipId("c_v1");
    const undo = selectUndo(useVersionStore.getState());
    expect(undo.undoDepth).toBe(20);
    expect(undo.currentIndex).toBe(0);
  });
});

// --- EC-V04: Undo at empty (no entries) ---
describe("EC-V04: Undo at empty / redo branch point", () => {
  beforeEach(() => {
    useVersionStore.setState(useVersionStore.getInitialState());
  });

  it("selectUndo returns empty state for clip with no undo history", () => {
    useVersionStore.getState().setActiveClipId("c_nohistory");
    const undo = selectUndo(useVersionStore.getState());
    expect(undo.entries).toEqual([]);
    expect(undo.undoDepth).toBe(0);
    expect(undo.redoDepth).toBe(0);
  });

  it("selectUndo returns emptyUndo when no active clip", () => {
    const undo = selectUndo(useVersionStore.getState());
    expect(undo.entries).toEqual([]);
    expect(undo.maxSlots).toBe(20);
  });

  it("updateUndo on clip with branch point clears redo", () => {
    // Simulate: 5 entries, undo to index 2, make new edit (redo drops)
    const undoState: UndoState = {
      entries: [
        { index: 0, description: "A", timestamp: "2026-01-01T00:00:00Z" },
        { index: 1, description: "B", timestamp: "2026-01-01T00:00:00Z" },
        { index: 2, description: "C", timestamp: "2026-01-01T00:00:00Z" },
        { index: 3, description: "D", timestamp: "2026-01-01T00:00:00Z" },
        { index: 4, description: "E", timestamp: "2026-01-01T00:00:00Z" },
      ],
      currentIndex: 2, // undone to C
      undoDepth: 3,
      redoDepth: 2,
      maxSlots: 20,
    };
    useVersionStore.getState().loadVersions("c_branch", undoState, []);

    // New edit F at position 3 (replaces D, E)
    useVersionStore.getState().updateUndo("c_branch", {
      currentIndex: 3,
      undoDepth: 4,
      redoDepth: 0, // redo cleared
    });

    useVersionStore.getState().setActiveClipId("c_branch");
    const undo = selectUndo(useVersionStore.getState());
    expect(undo.redoDepth).toBe(0);
    expect(undo.undoDepth).toBe(4);
  });
});

// --- Conversation store: messages without active clip ---
describe("Conversation store: messages without active clip", () => {
  beforeEach(() => {
    useConversationStore.setState(useConversationStore.getInitialState());
  });

  it("addUserMessage with no active clip does nothing (EC-related)", () => {
    useConversationStore.getState().addUserMessage("orphan message");
    expect(useConversationStore.getState().messagesByClip).toEqual({});
  });

  it("addAiResponse with no active clip does nothing", () => {
    useConversationStore.getState().addAiResponse("AI says hello");
    expect(useConversationStore.getState().messagesByClip).toEqual({});
  });

  it("addResultCard with no active clip does nothing", () => {
    useConversationStore.getState().addResultCard({
      clipId: "c_orphan",
      clipName: "orphan",
      duration: 1,
      frameCount: 30,
      description: "test",
      status: "pending",
    });
    expect(useConversationStore.getState().messagesByClip).toEqual({});
  });

  it("addError with no active clip does nothing", () => {
    useConversationStore.getState().addError("Something failed");
    expect(useConversationStore.getState().messagesByClip).toEqual({});
  });

  it("addSystemStatus with no active clip does nothing", () => {
    useConversationStore.getState().addSystemStatus("Processing...");
    expect(useConversationStore.getState().messagesByClip).toEqual({});
  });

  it("addContextConfirmation with no active clip does nothing", () => {
    useConversationStore.getState().addContextConfirmation({
      summary: "test",
      tags: [],
      status: "pending",
    });
    expect(useConversationStore.getState().messagesByClip).toEqual({});
  });

  it("clearMessages with no active clip does nothing", () => {
    // First add messages to a clip
    useConversationStore.getState().setActiveClipId("c_1");
    useConversationStore.getState().addUserMessage("msg");
    // Then clear active clip
    useConversationStore.getState().setActiveClipId(null);
    useConversationStore.getState().clearMessages();
    // Original messages should still exist
    useConversationStore.getState().setActiveClipId("c_1");
    expect(selectMessages(useConversationStore.getState())).toHaveLength(1);
  });

  it("updateResultCardStatus with no active clip does nothing", () => {
    useConversationStore.getState().setActiveClipId("c_1");
    useConversationStore.getState().addResultCard({
      clipId: "c_r1",
      clipName: "test",
      duration: 1,
      frameCount: 30,
      description: "test",
      status: "pending",
    });
    const msgId = selectMessages(useConversationStore.getState())[0].id;

    // Switch to null clip, try update
    useConversationStore.getState().setActiveClipId(null);
    useConversationStore.getState().updateResultCardStatus(msgId, "accepted");

    // Original should be unchanged
    useConversationStore.getState().setActiveClipId("c_1");
    const msg = selectMessages(useConversationStore.getState())[0];
    expect(msg.type === "result-card" && msg.status).toBe("pending");
  });
});

// --- EC-U10: Compare mode with deleted clip ---
describe("EC-U10: Compare mode with deleted clip", () => {
  beforeEach(() => {
    useProjectStore.setState(useProjectStore.getInitialState());
    useUIStore.setState(useUIStore.getInitialState());
  });

  it("exits compare mode when compared clip is deleted", () => {
    useProjectStore.getState().addClip(clipWalk);
    useUIStore.getState().setViewportMode("compare");
    useUIStore.getState().setCompareClipId(clipWalk.id);

    useProjectStore.getState().removeClip(clipWalk.id);

    expect(useUIStore.getState().viewportMode).toBe("preview");
    expect(useUIStore.getState().compareClipId).toBeNull();
  });

  it("does not exit compare mode when a different clip is deleted", () => {
    const otherClip: AnimationClip = { ...clipWalk, id: "c_other", name: "other" };
    useProjectStore.getState().addClip(clipWalk);
    useProjectStore.getState().addClip(otherClip);
    useUIStore.getState().setViewportMode("compare");
    useUIStore.getState().setCompareClipId(clipWalk.id);

    useProjectStore.getState().removeClip(otherClip.id);

    expect(useUIStore.getState().viewportMode).toBe("compare");
    expect(useUIStore.getState().compareClipId).toBe(clipWalk.id);
  });
});

// --- EC-A07: Very small duration (boundary) ---
describe("EC-A07: Very small duration clip", () => {
  it("resetForClip handles minimum valid duration (0.01s at 30fps)", () => {
    useAnimationStore.setState(useAnimationStore.getInitialState());
    const totalFrames = Math.round(0.01 * 30); // 0.3 -> 0
    useAnimationStore.getState().resetForClip(totalFrames, false);
    expect(useAnimationStore.getState().totalFrames).toBe(0);
    expect(useAnimationStore.getState().currentFrame).toBe(0);
  });

  it("clip with minimum duration can be stored", () => {
    const tinyClip: AnimationClip = {
      ...clipWalk,
      id: "c_tiny",
      name: "blink",
      duration: 0.01,
      curves: [
        {
          bonePath: "Hips",
          property: "position",
          axis: "y",
          keyframes: [{ t: 0, v: 1, ti: 0, to: 0 }],
        },
      ],
    };
    useProjectStore.setState(useProjectStore.getInitialState());
    useProjectStore.getState().addClip(tinyClip);
    expect(useProjectStore.getState().clips[0].duration).toBe(0.01);
  });
});

// --- Version store: snapshots isolation and max limit handling ---
describe("Version store: snapshot edge cases", () => {
  beforeEach(() => {
    useVersionStore.setState(useVersionStore.getInitialState());
  });

  it("adding many snapshots to a clip does not interfere with other clips", () => {
    for (let i = 0; i < 10; i++) {
      useVersionStore.getState().addSnapshot("c_a", {
        snapshotId: `n_a${i}`,
        name: `snap-a-${i}`,
        parentSnapshotId: null,
        createdAt: "2026-01-01T00:00:00Z",
      });
    }
    useVersionStore.getState().addSnapshot("c_b", {
      snapshotId: "n_b1",
      name: "snap-b-1",
      parentSnapshotId: null,
      createdAt: "2026-01-01T00:00:00Z",
    });

    useVersionStore.getState().setActiveClipId("c_a");
    expect(selectSnapshots(useVersionStore.getState())).toHaveLength(10);

    useVersionStore.getState().setActiveClipId("c_b");
    expect(selectSnapshots(useVersionStore.getState())).toHaveLength(1);
  });

  it("removing all snapshots from a clip leaves empty array", () => {
    useVersionStore.getState().addSnapshot("c_x", {
      snapshotId: "n_1",
      name: "one",
      parentSnapshotId: null,
      createdAt: "2026-01-01T00:00:00Z",
    });
    useVersionStore.getState().removeSnapshot("c_x", "n_1");
    useVersionStore.getState().setActiveClipId("c_x");
    expect(selectSnapshots(useVersionStore.getState())).toEqual([]);
  });

  it("removing a non-existent snapshot is a no-op", () => {
    useVersionStore.getState().addSnapshot("c_y", {
      snapshotId: "n_exist",
      name: "existing",
      parentSnapshotId: null,
      createdAt: "2026-01-01T00:00:00Z",
    });
    // Remove non-existent
    useVersionStore.getState().removeSnapshot("c_y", "n_ghost");
    useVersionStore.getState().setActiveClipId("c_y");
    expect(selectSnapshots(useVersionStore.getState())).toHaveLength(1);
  });

  it("reset clears all version data across all clips", () => {
    useVersionStore.getState().addSnapshot("c_a", {
      snapshotId: "n_1",
      name: "snap",
      parentSnapshotId: null,
      createdAt: "2026-01-01T00:00:00Z",
    });
    useVersionStore.getState().loadVersions(
      "c_a",
      {
        entries: [{ index: 0, description: "test", timestamp: "2026-01-01T00:00:00Z" }],
        currentIndex: 0,
        undoDepth: 1,
        redoDepth: 0,
        maxSlots: 20,
      },
      [],
    );
    useVersionStore.getState().setActiveClipId("c_a");

    useVersionStore.getState().reset();

    expect(useVersionStore.getState().activeClipId).toBeNull();
    expect(useVersionStore.getState().undoByClip).toEqual({});
    expect(useVersionStore.getState().snapshotsByClip).toEqual({});
  });
});
