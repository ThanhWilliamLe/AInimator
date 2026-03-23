// src/stores/__tests__/animation-store.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { useAnimationStore } from "../animation-store";

describe("AnimationStore", () => {
  beforeEach(() => {
    useAnimationStore.setState(useAnimationStore.getInitialState());
  });

  it("starts not playing", () => {
    expect(useAnimationStore.getState().playing).toBe(false);
  });

  it("toggles playback", () => {
    useAnimationStore.getState().togglePlay();
    expect(useAnimationStore.getState().playing).toBe(true);
  });

  it("sets frame", () => {
    useAnimationStore.getState().setFrame(15);
    expect(useAnimationStore.getState().currentFrame).toBe(15);
  });

  it("sets speed", () => {
    useAnimationStore.getState().setSpeed(0.5);
    expect(useAnimationStore.getState().speed).toBe(0.5);
  });

  it("toggles loop", () => {
    useAnimationStore.getState().toggleLoop();
    expect(useAnimationStore.getState().loop).toBe(false);
  });

  it("resets on clip change", () => {
    useAnimationStore.getState().setFrame(10);
    useAnimationStore.getState().togglePlay();
    useAnimationStore.getState().resetForClip(30, true);
    expect(useAnimationStore.getState().currentFrame).toBe(0);
    expect(useAnimationStore.getState().playing).toBe(false);
    expect(useAnimationStore.getState().totalFrames).toBe(30);
  });
});
