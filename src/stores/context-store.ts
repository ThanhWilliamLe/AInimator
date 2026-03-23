// src/stores/context-store.ts
import { create } from "zustand";
import type { StyleProfile } from "@/types/context";

interface ContextState {
  styleProfile: StyleProfile | null;
  referenceClipIds: string[];
  isStale: boolean;
  /** Pending (unconfirmed) style profile from the latest analyze-context result */
  pendingProfile: StyleProfile | null;
  isAnalyzing: boolean;
  setStyleProfile: (profile: StyleProfile) => void;
  setReferenceClipIds: (clipIds: string[]) => void;
  addReferenceClip: (clipId: string) => void;
  removeReferenceClip: (clipId: string) => void;
  markStale: () => void;
  clearStaleness: () => void;
  setPendingProfile: (profile: StyleProfile | null) => void;
  confirmPending: () => void;
  setAnalyzing: (analyzing: boolean) => void;
  reset: () => void;
}

export const useContextStore = create<ContextState>()((set, get) => ({
  styleProfile: null,
  referenceClipIds: [],
  isStale: false,
  pendingProfile: null,
  isAnalyzing: false,
  setStyleProfile: (profile) => set({ styleProfile: profile, isStale: false }),
  setReferenceClipIds: (clipIds) => set((s) => ({
    referenceClipIds: clipIds,
    isStale: s.styleProfile !== null,
  })),
  addReferenceClip: (clipId) => set((s) => {
    if (s.referenceClipIds.includes(clipId)) return {};
    if (s.referenceClipIds.length >= 5) return {};
    const updated = [...s.referenceClipIds, clipId];
    return {
      referenceClipIds: updated,
      isStale: s.styleProfile !== null,
    };
  }),
  removeReferenceClip: (clipId) => set((s) => ({
    referenceClipIds: s.referenceClipIds.filter((id) => id !== clipId),
    isStale: s.styleProfile !== null,
  })),
  markStale: () => set({ isStale: true }),
  clearStaleness: () => set({ isStale: false }),
  setPendingProfile: (profile) => set({ pendingProfile: profile }),
  confirmPending: () => {
    const { pendingProfile } = get();
    if (pendingProfile) {
      set({ styleProfile: pendingProfile, pendingProfile: null, isStale: false });
    }
  },
  setAnalyzing: (analyzing) => set({ isAnalyzing: analyzing }),
  reset: () => set({
    styleProfile: null,
    referenceClipIds: [],
    isStale: false,
    pendingProfile: null,
    isAnalyzing: false,
  }),
}));

// DEV: Expose store for test bridge
if (import.meta.env.DEV) {
  (window as any).__zustandStores ??= {};
  (window as any).__zustandStores.context = useContextStore;
}
