// src/stores/project-store.ts
import { create } from "zustand";
import type { AnimationClip } from "@/types/animation";
import type { Skeleton } from "@/types/skeleton";
import { useUIStore } from "./ui-store";

interface ProjectState {
  projectName: string | null;
  projectPath: string | null;
  skeleton: Skeleton | null;
  skeletonId: string | null;
  clips: AnimationClip[];
  activeClipId: string | null;
  loadProject: (data: {
    name: string;
    path: string;
    clips: AnimationClip[];
    skeleton: Skeleton | null;
    skeletonId?: string;
  }) => void;
  closeProject: () => void;
  setSkeleton: (skeleton: Skeleton, skeletonId?: string) => void;
  setActiveClipId: (clipId: string | null) => void;
  addClip: (clip: AnimationClip) => void;
  removeClip: (clipId: string) => void;
  updateClip: (clipId: string, updates: Partial<AnimationClip>) => void;
}

export const useProjectStore = create<ProjectState>()((set) => ({
  projectName: null,
  projectPath: null,
  skeleton: null,
  skeletonId: null,
  clips: [],
  activeClipId: null,
  loadProject: ({ name, path, clips, skeleton, skeletonId }) =>
    set({
      projectName: name,
      projectPath: path,
      clips,
      skeleton,
      skeletonId: skeletonId ?? null,
      activeClipId: null,
    }),
  closeProject: () =>
    set({
      projectName: null,
      projectPath: null,
      skeleton: null,
      skeletonId: null,
      clips: [],
      activeClipId: null,
    }),
  setSkeleton: (skeleton, skeletonId) => set({ skeleton, skeletonId: skeletonId ?? null }),
  setActiveClipId: (clipId) => set({ activeClipId: clipId }),
  addClip: (clip) => set((s) => ({ clips: [...s.clips, clip] })),
  removeClip: (clipId) => {
    // Guard compare mode: exit if comparing the deleted clip
    const uiState = useUIStore.getState();
    if (uiState.compareClipId === clipId) {
      uiState.setViewportMode("preview");
      uiState.setCompareClipId(null);
    }
    set((s) => ({
      clips: s.clips.filter((c) => c.id !== clipId),
      activeClipId: s.activeClipId === clipId ? null : s.activeClipId,
    }));
  },
  updateClip: (clipId, updates) =>
    set((s) => ({
      clips: s.clips.map((c) => (c.id === clipId ? { ...c, ...updates } : c)),
    })),
}));

// DEV: Expose store for test bridge
if (import.meta.env.DEV) {
  (window as any).__zustandStores ??= {};
  (window as any).__zustandStores.project = useProjectStore;
}
