// src/types/version.ts
export interface UndoEntry {
  index: number;
  description: string;
  timestamp: string;
}

export interface UndoState {
  entries: UndoEntry[];
  currentIndex: number;
  undoDepth: number;
  redoDepth: number;
  maxSlots: number;
}

export interface SnapshotEntry {
  snapshotId: string;
  name: string;
  parentSnapshotId: string | null;
  createdAt: string;
}

export interface VersionState {
  undo: UndoState;
  snapshots: SnapshotEntry[];
}
