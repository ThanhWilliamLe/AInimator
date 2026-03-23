// src/stores/__tests__/clip-deletion-during-analysis.test.ts
// Q-M1 / EC-X02: Clip deletion during context analysis
// Tests: what happens when a clip is deleted while context analysis is in progress
import { describe, it, expect, beforeEach } from "vitest";
import { useContextStore } from "../context-store";
import { useProjectStore } from "../project-store";
import { useConversationStore } from "../conversation-store";
import { useUIStore } from "../ui-store";
import { clipWalk } from "@/test/fixtures/clip-walk";
import type { AnimationClip } from "@/types/animation";
import type { StyleProfile } from "@/types/context";

const clipB: AnimationClip = {
  ...clipWalk,
  id: "c_test2",
  name: "run-fast",
};

const mockProfile: StyleProfile = {
  version: 1,
  summary: "Test style",
  tags: ["snappy"],
  metrics: {},
  referenceClips: [clipWalk.id, clipB.id],
  analyzedAt: "2026-03-22T10:00:00Z",
};

describe("Clip Deletion During Analysis (Q-M1 / EC-X02)", () => {
  beforeEach(() => {
    useContextStore.getState().reset();
    useProjectStore.setState(useProjectStore.getInitialState());
    useUIStore.setState(useUIStore.getInitialState());
    useConversationStore.setState(useConversationStore.getInitialState());
  });

  it("does not crash when a referenced clip is deleted during analysis", () => {
    // Setup: two clips in project, both as context references, analysis in progress
    useProjectStore.getState().addClip(clipWalk);
    useProjectStore.getState().addClip(clipB);
    useContextStore.getState().addReferenceClip(clipWalk.id);
    useContextStore.getState().addReferenceClip(clipB.id);
    useContextStore.getState().setAnalyzing(true);

    // Delete clip A while analysis is in progress
    useProjectStore.getState().removeClip(clipWalk.id);

    // Context store should still be analyzing (analysis was already dispatched)
    expect(useContextStore.getState().isAnalyzing).toBe(true);

    // Reference clips still list the deleted clip (context store doesn't auto-sync)
    expect(useContextStore.getState().referenceClipIds).toContain(clipWalk.id);

    // Project store no longer has the clip
    expect(useProjectStore.getState().clips.find((c) => c.id === clipWalk.id)).toBeUndefined();
  });

  it("leaves no orphaned isAnalyzing state when analysis completes after clip deletion", () => {
    useProjectStore.getState().addClip(clipWalk);
    useContextStore.getState().addReferenceClip(clipWalk.id);
    useContextStore.getState().setAnalyzing(true);

    // Delete the clip
    useProjectStore.getState().removeClip(clipWalk.id);

    // Simulate analysis completion: result arrives, we set analyzing = false
    useContextStore.getState().setAnalyzing(false);
    expect(useContextStore.getState().isAnalyzing).toBe(false);
  });

  it("can set pending profile even after referenced clip is deleted", () => {
    useProjectStore.getState().addClip(clipWalk);
    useProjectStore.getState().addClip(clipB);
    useContextStore.getState().addReferenceClip(clipWalk.id);
    useContextStore.getState().addReferenceClip(clipB.id);
    useContextStore.getState().setAnalyzing(true);

    // Delete clip A
    useProjectStore.getState().removeClip(clipWalk.id);

    // Analysis result arrives (references deleted clip A in its data)
    useContextStore.getState().setPendingProfile(mockProfile);
    useContextStore.getState().setAnalyzing(false);

    expect(useContextStore.getState().pendingProfile).toBeDefined();
    expect(useContextStore.getState().pendingProfile?.referenceClips).toContain(clipWalk.id);
  });

  it("confirms pending profile that references a deleted clip without error", () => {
    useContextStore.getState().addReferenceClip(clipWalk.id);
    useContextStore.getState().setPendingProfile(mockProfile);

    // Confirm the pending profile (which references clipWalk which may be deleted)
    useContextStore.getState().confirmPending();

    expect(useContextStore.getState().styleProfile).toEqual(mockProfile);
    expect(useContextStore.getState().pendingProfile).toBeNull();
  });

  it("clears active clip ID when the active clip is deleted during analysis", () => {
    useProjectStore.getState().addClip(clipWalk);
    useProjectStore.getState().setActiveClipId(clipWalk.id);
    useContextStore.getState().setAnalyzing(true);

    useProjectStore.getState().removeClip(clipWalk.id);

    // Active clip should be nulled out by project store
    expect(useProjectStore.getState().activeClipId).toBeNull();
    // Analysis flag should still be set (it runs independently)
    expect(useContextStore.getState().isAnalyzing).toBe(true);
  });

  it("removing a reference clip after analysis marks context as stale", () => {
    useProjectStore.getState().addClip(clipWalk);
    useProjectStore.getState().addClip(clipB);
    useContextStore.getState().addReferenceClip(clipWalk.id);
    useContextStore.getState().addReferenceClip(clipB.id);
    useContextStore.getState().setStyleProfile(mockProfile);
    useContextStore.getState().clearStaleness();

    // Remove reference to the deleted clip
    useContextStore.getState().removeReferenceClip(clipWalk.id);

    expect(useContextStore.getState().isStale).toBe(true);
    expect(useContextStore.getState().referenceClipIds).toEqual([clipB.id]);
  });

  it("reset clears all context state including analyzing flag", () => {
    useContextStore.getState().setAnalyzing(true);
    useContextStore.getState().addReferenceClip(clipWalk.id);
    useContextStore.getState().setPendingProfile(mockProfile);

    useContextStore.getState().reset();

    expect(useContextStore.getState().isAnalyzing).toBe(false);
    expect(useContextStore.getState().referenceClipIds).toEqual([]);
    expect(useContextStore.getState().pendingProfile).toBeNull();
  });
});
