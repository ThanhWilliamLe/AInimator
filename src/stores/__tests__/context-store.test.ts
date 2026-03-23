// src/stores/__tests__/context-store.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { useContextStore } from "@/stores/context-store";
import type { StyleProfile } from "@/types/context";

const mockProfile: StyleProfile = {
  version: 1,
  summary: "Test style",
  tags: ["snappy", "grounded"],
  metrics: { speed: "fast" },
  referenceClips: [],
  analyzedAt: "2026-03-22T10:00:00Z",
};

describe("ContextStore", () => {
  beforeEach(() => {
    useContextStore.getState().reset();
  });

  it("starts with no profile", () => {
    expect(useContextStore.getState().styleProfile).toBeNull();
    expect(useContextStore.getState().isStale).toBe(false);
  });

  it("marks stale when references change after profile exists", () => {
    useContextStore.getState().setStyleProfile({
      version: 1,
      summary: "test",
      tags: ["tag1"],
      metrics: {},
      referenceClips: ["c_1"],
      analyzedAt: "2026-01-01T00:00:00Z",
    });
    useContextStore.getState().setReferenceClipIds(["c_1", "c_2"]);
    expect(useContextStore.getState().isStale).toBe(true);
  });

  it("does not mark stale when no profile exists", () => {
    useContextStore.getState().setReferenceClipIds(["c_1"]);
    expect(useContextStore.getState().isStale).toBe(false);
  });

  it("addReferenceClip adds a clip and marks stale when profile exists", () => {
    useContextStore.getState().setStyleProfile(mockProfile);
    useContextStore.getState().addReferenceClip("c_1");
    const state = useContextStore.getState();
    expect(state.referenceClipIds).toEqual(["c_1"]);
    expect(state.isStale).toBe(true);
  });

  it("addReferenceClip does not duplicate existing clips", () => {
    useContextStore.getState().addReferenceClip("c_1");
    useContextStore.getState().addReferenceClip("c_1");
    expect(useContextStore.getState().referenceClipIds).toEqual(["c_1"]);
  });

  it("addReferenceClip enforces max 5 clips", () => {
    for (let i = 1; i <= 6; i++) {
      useContextStore.getState().addReferenceClip(`c_${i}`);
    }
    const ids = useContextStore.getState().referenceClipIds;
    expect(ids).toHaveLength(5);
    expect(ids).toEqual(["c_1", "c_2", "c_3", "c_4", "c_5"]);
  });

  it("removeReferenceClip removes and marks stale", () => {
    useContextStore.getState().addReferenceClip("c_1");
    useContextStore.getState().addReferenceClip("c_2");
    useContextStore.getState().setStyleProfile(mockProfile);
    useContextStore.getState().clearStaleness();
    useContextStore.getState().removeReferenceClip("c_1");
    const state = useContextStore.getState();
    expect(state.referenceClipIds).toEqual(["c_2"]);
    expect(state.isStale).toBe(true);
  });

  it("setPendingProfile stores pending profile", () => {
    useContextStore.getState().setPendingProfile(mockProfile);
    expect(useContextStore.getState().pendingProfile).toEqual(mockProfile);
  });

  it("confirmPending moves pending to styleProfile", () => {
    useContextStore.getState().setPendingProfile(mockProfile);
    useContextStore.getState().markStale();
    useContextStore.getState().confirmPending();
    const state = useContextStore.getState();
    expect(state.styleProfile).toEqual(mockProfile);
    expect(state.pendingProfile).toBeNull();
    expect(state.isStale).toBe(false);
  });

  it("confirmPending does nothing when no pending", () => {
    useContextStore.getState().setStyleProfile(mockProfile);
    useContextStore.getState().markStale();
    useContextStore.getState().confirmPending();
    const state = useContextStore.getState();
    expect(state.styleProfile).toEqual(mockProfile);
    expect(state.isStale).toBe(true);
  });

  it("setAnalyzing sets analyzing flag", () => {
    expect(useContextStore.getState().isAnalyzing).toBe(false);
    useContextStore.getState().setAnalyzing(true);
    expect(useContextStore.getState().isAnalyzing).toBe(true);
    useContextStore.getState().setAnalyzing(false);
    expect(useContextStore.getState().isAnalyzing).toBe(false);
  });

  it("reset clears all state including new fields", () => {
    useContextStore.getState().setStyleProfile(mockProfile);
    useContextStore.getState().addReferenceClip("c_1");
    useContextStore.getState().setPendingProfile(mockProfile);
    useContextStore.getState().setAnalyzing(true);
    useContextStore.getState().markStale();
    useContextStore.getState().reset();
    const state = useContextStore.getState();
    expect(state.styleProfile).toBeNull();
    expect(state.referenceClipIds).toEqual([]);
    expect(state.isStale).toBe(false);
    expect(state.pendingProfile).toBeNull();
    expect(state.isAnalyzing).toBe(false);
  });
});
