// src/stores/animation-store.ts
import { create } from "zustand";

interface AnimationState {
  playing: boolean;
  currentFrame: number;
  totalFrames: number;
  fps: number;
  speed: number;
  loop: boolean;
  togglePlay: () => void;
  play: () => void;
  pause: () => void;
  setFrame: (frame: number) => void;
  setSpeed: (speed: number) => void;
  toggleLoop: () => void;
  resetForClip: (totalFrames: number, loop: boolean) => void;
}

export const useAnimationStore = create<AnimationState>()((set) => ({
  playing: false,
  currentFrame: 0,
  totalFrames: 0,
  fps: 30,
  speed: 1,
  loop: true,
  togglePlay: () => set((s) => ({ playing: !s.playing })),
  play: () => set({ playing: true }),
  pause: () => set({ playing: false }),
  setFrame: (frame) => set({ currentFrame: frame }),
  setSpeed: (speed) => set({ speed }),
  toggleLoop: () => set((s) => ({ loop: !s.loop })),
  resetForClip: (totalFrames, loop) =>
    set({ currentFrame: 0, totalFrames, playing: false, loop }),
}));

// DEV: Expose store for test bridge
if (import.meta.env.DEV) {
  (window as any).__zustandStores ??= {};
  (window as any).__zustandStores.animation = useAnimationStore;
}
