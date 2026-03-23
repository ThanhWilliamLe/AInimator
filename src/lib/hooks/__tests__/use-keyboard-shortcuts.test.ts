// src/lib/hooks/__tests__/use-keyboard-shortcuts.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { useAnimationStore } from "@/stores/animation-store";
import { useProjectStore } from "@/stores/project-store";

// These are store-level behavior tests for what the keyboard shortcuts trigger.
// The actual keydown event wiring is tested via component integration tests.

describe("Keyboard shortcut store behaviors", () => {
  beforeEach(() => {
    useAnimationStore.setState(useAnimationStore.getInitialState());
    useProjectStore.setState(useProjectStore.getInitialState());
  });

  it("Space toggles playback", () => {
    expect(useAnimationStore.getState().playing).toBe(false);
    useAnimationStore.getState().togglePlay();
    expect(useAnimationStore.getState().playing).toBe(true);
    useAnimationStore.getState().togglePlay();
    expect(useAnimationStore.getState().playing).toBe(false);
  });

  it("Left arrow steps back one frame (clamped at 0)", () => {
    useAnimationStore.getState().resetForClip(30, true);
    useAnimationStore.getState().setFrame(5);
    const { currentFrame, setFrame } = useAnimationStore.getState();
    setFrame(Math.max(0, currentFrame - 1));
    expect(useAnimationStore.getState().currentFrame).toBe(4);

    // Clamp at 0
    useAnimationStore.getState().setFrame(0);
    const state = useAnimationStore.getState();
    state.setFrame(Math.max(0, state.currentFrame - 1));
    expect(useAnimationStore.getState().currentFrame).toBe(0);
  });

  it("Right arrow steps forward one frame (clamped at totalFrames)", () => {
    useAnimationStore.getState().resetForClip(30, true);
    useAnimationStore.getState().setFrame(28);
    const { currentFrame, totalFrames, setFrame } = useAnimationStore.getState();
    setFrame(Math.min(totalFrames, currentFrame + 1));
    expect(useAnimationStore.getState().currentFrame).toBe(29);

    // Clamp at totalFrames
    useAnimationStore.getState().setFrame(30);
    const state2 = useAnimationStore.getState();
    state2.setFrame(Math.min(state2.totalFrames, state2.currentFrame + 1));
    expect(useAnimationStore.getState().currentFrame).toBe(30);
  });
});
