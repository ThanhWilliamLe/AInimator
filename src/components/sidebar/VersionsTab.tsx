// src/components/sidebar/VersionsTab.tsx
import { useCallback, useState } from "react";
import { useVersionStore, selectUndo, selectSnapshots } from "@/stores/version-store";
import { useProjectStore } from "@/stores/project-store";
import { useAnimationStore } from "@/stores/animation-store";
import { invoke } from "@/lib/ipc/invoke";
import { performUndo, performRedo } from "@/lib/actions/animation-actions";

/** Format a timestamp as relative time (e.g., "2m ago", "1h ago"). */
function formatRelativeTime(iso: string): string {
  try {
    const diff = Date.now() - new Date(iso).getTime();
    if (diff < 0) return "just now";
    const seconds = Math.floor(diff / 1000);
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  } catch {
    return "saved";
  }
}

export function VersionsTab() {
  const activeClipId = useProjectStore((s) => s.activeClipId);
  const undo = useVersionStore(selectUndo);
  const snapshots = useVersionStore(selectSnapshots);
  const [snapshotName, setSnapshotName] = useState("");
  const [showNameInput, setShowNameInput] = useState(false);

  const handleSaveSnapshot = useCallback(async () => {
    if (!activeClipId || !snapshotName.trim()) return;
    try {
      await invoke("version:save_snapshot", {
        clipId: activeClipId,
        name: snapshotName.trim(),
      });
      setSnapshotName("");
      setShowNameInput(false);
      // Snapshot list updated via version:snapshot-changed event
    } catch {
      // save failed
    }
  }, [activeClipId, snapshotName]);

  const handleRestoreSnapshot = useCallback(
    async (snapshotId: string) => {
      if (!activeClipId) return;
      try {
        const result = await invoke("version:restore_snapshot", {
          clipId: activeClipId,
          snapshotId,
        });
        useProjectStore.getState().updateClip(activeClipId, result.clip);
        const totalFrames = Math.round(result.clip.duration * result.clip.fps);
        useAnimationStore.getState().resetForClip(totalFrames, result.clip.loop);
      } catch {
        // restore failed
      }
    },
    [activeClipId],
  );

  const handleDeleteSnapshot = useCallback(
    async (snapshotId: string) => {
      if (!activeClipId) return;
      try {
        await invoke("version:delete_snapshot", { clipId: activeClipId, snapshotId });
        // Snapshot list updated via version:snapshot-changed event
      } catch {
        // delete failed
      }
    },
    [activeClipId],
  );

  if (!activeClipId) {
    return <p className="text-sm text-text-muted">Select a clip to view versions</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
          Undo History
        </h3>
        <span className="text-xs text-text-muted">
          Undo: {undo.undoDepth} / Redo: {undo.redoDepth}
        </span>
      </div>
      <div className="flex gap-1">
        <button
          onClick={performUndo}
          disabled={undo.undoDepth === 0}
          className="px-2 py-1 text-xs bg-bg-raised hover:bg-bg-hover rounded text-text-secondary disabled:opacity-40 transition-colors"
        >
          Undo
        </button>
        <button
          onClick={performRedo}
          disabled={undo.redoDepth === 0}
          className="px-2 py-1 text-xs bg-bg-raised hover:bg-bg-hover rounded text-text-secondary disabled:opacity-40 transition-colors"
        >
          Redo
        </button>
      </div>
      {undo.entries.length === 0 ? (
        <p className="text-sm text-text-muted">No undo history</p>
      ) : (
        <ul className="space-y-1">
          {undo.entries.map((entry, i) => (
            <li
              key={entry.index}
              className={`text-sm p-1.5 rounded ${i === undo.currentIndex ? "bg-bg-hover text-text-primary" : "text-text-muted"}`}
            >
              {entry.description}
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
          Snapshots
        </h3>
        <button
          onClick={() => setShowNameInput(!showNameInput)}
          className="text-xs text-text-secondary hover:text-text-primary transition-colors"
        >
          Save snapshot
        </button>
      </div>
      {showNameInput && (
        <div className="flex gap-1">
          <input
            type="text"
            value={snapshotName}
            onChange={(e) => setSnapshotName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSaveSnapshot()}
            placeholder="Snapshot name..."
            className="flex-1 text-sm bg-bg-raised text-text-primary rounded px-2 py-1 border border-border-active focus:border-accent outline-none"
            maxLength={100}
            autoFocus
          />
          <button
            onClick={handleSaveSnapshot}
            disabled={!snapshotName.trim()}
            className="px-2 py-1 text-xs bg-bg-hover hover:bg-bg-surface rounded text-text-secondary disabled:opacity-40 transition-colors"
          >
            Save
          </button>
        </div>
      )}
      {snapshots.length === 0 ? (
        <p className="text-sm text-text-muted">No saved snapshots</p>
      ) : (
        <ul className="space-y-1">
          {snapshots.map((snap) => (
            <li
              key={snap.snapshotId}
              className="flex items-center gap-1 text-sm text-text-secondary p-1.5 hover:bg-bg-raised rounded group"
            >
              <button
                onClick={() => handleRestoreSnapshot(snap.snapshotId)}
                className="flex-1 text-left truncate hover:text-text-primary transition-colors"
              >
                {snap.name}
                <span className="text-xs text-text-muted ml-1">
                  {snap.createdAt ? formatRelativeTime(snap.createdAt) : "saved"}
                </span>
              </button>
              <button
                onClick={() => handleDeleteSnapshot(snap.snapshotId)}
                className="text-text-muted hover:text-error opacity-0 group-hover:opacity-100 transition-all text-xs"
                title="Delete snapshot"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
