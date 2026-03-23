// src/stores/version-store.ts
import { create } from "zustand";
import type { UndoState, SnapshotEntry } from "@/types/version";

const emptyUndo: UndoState = { entries: [], currentIndex: 0, undoDepth: 0, redoDepth: 0, maxSlots: 20 };

interface VersionStoreState {
  activeClipId: string | null;
  undoByClip: Record<string, UndoState>;
  snapshotsByClip: Record<string, SnapshotEntry[]>;
  setActiveClipId: (clipId: string | null) => void;
  loadVersions: (clipId: string, undo: UndoState, snapshots: SnapshotEntry[]) => void;
  updateUndo: (clipId: string, undo: Partial<UndoState>) => void;
  setSnapshots: (clipId: string, snapshots: SnapshotEntry[]) => void;
  addSnapshot: (clipId: string, snapshot: SnapshotEntry) => void;
  removeSnapshot: (clipId: string, snapshotId: string) => void;
  reset: () => void;
}

export const useVersionStore = create<VersionStoreState>()((set) => ({
  activeClipId: null,
  undoByClip: {},
  snapshotsByClip: {},
  setActiveClipId: (clipId) => set({ activeClipId: clipId }),
  loadVersions: (clipId, undo, snapshots) => set((s) => ({
    undoByClip: { ...s.undoByClip, [clipId]: undo },
    snapshotsByClip: { ...s.snapshotsByClip, [clipId]: snapshots },
  })),
  updateUndo: (clipId, partial) => set((s) => ({
    undoByClip: { ...s.undoByClip, [clipId]: { ...(s.undoByClip[clipId] ?? emptyUndo), ...partial } },
  })),
  setSnapshots: (clipId, snapshots) => set((s) => ({
    snapshotsByClip: { ...s.snapshotsByClip, [clipId]: snapshots },
  })),
  addSnapshot: (clipId, snapshot) => set((s) => ({
    snapshotsByClip: { ...s.snapshotsByClip, [clipId]: [...(s.snapshotsByClip[clipId] ?? []), snapshot] },
  })),
  removeSnapshot: (clipId, snapshotId) => set((s) => ({
    snapshotsByClip: { ...s.snapshotsByClip, [clipId]: (s.snapshotsByClip[clipId] ?? []).filter((sn) => sn.snapshotId !== snapshotId) },
  })),
  reset: () => set({ activeClipId: null, undoByClip: {}, snapshotsByClip: {} }),
}));

// Selectors for current clip
export const selectUndo = (s: VersionStoreState): UndoState =>
  s.activeClipId ? (s.undoByClip[s.activeClipId] ?? emptyUndo) : emptyUndo;
export const selectSnapshots = (s: VersionStoreState): SnapshotEntry[] =>
  s.activeClipId ? (s.snapshotsByClip[s.activeClipId] ?? []) : [];

// DEV: Expose store for test bridge
if (import.meta.env.DEV) {
  (window as any).__zustandStores ??= {};
  (window as any).__zustandStores.version = useVersionStore;
}
