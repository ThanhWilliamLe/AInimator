// src/components/sidebar/ProjectTab.tsx
import { useCallback, useEffect, useState, useRef } from "react";
import { Bone, FileAudio, Download, Copy, Pencil, Trash2, Plus, Upload, ExternalLink } from "lucide-react";
import { useProjectStore } from "@/stores/project-store";
import { useConversationStore } from "@/stores/conversation-store";
import { useVersionStore } from "@/stores/version-store";
import { useAnimationStore } from "@/stores/animation-store";
import { useSettingsStore } from "@/stores/settings-store";
import { invoke } from "@/lib/ipc/invoke";
import { clipId as generateClipId } from "@/lib/entity-id";

interface ContextMenuState {
  clipId: string;
  x: number;
  y: number;
}

export function ProjectTab() {
  const skeleton = useProjectStore((s) => s.skeleton);
  const clips = useProjectStore((s) => s.clips);
  const activeClipId = useProjectStore((s) => s.activeClipId);
  const addClip = useProjectStore((s) => s.addClip);
  const removeClip = useProjectStore((s) => s.removeClip);
  const updateClip = useProjectStore((s) => s.updateClip);
  const projectSetActiveClipId = useProjectStore((s) => s.setActiveClipId);
  const conversationSetActiveClipId = useConversationStore((s) => s.setActiveClipId);
  const versionSetActiveClipId = useVersionStore((s) => s.setActiveClipId);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);

  // #7: Clip search/filter
  const [filterQuery, setFilterQuery] = useState("");

  // #11: Inline rename state
  const [renamingClipId, setRenamingClipId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const renameInputRef = useRef<HTMLInputElement>(null);

  // #11: Inline delete confirmation state
  const [deletingClipId, setDeletingClipId] = useState<string | null>(null);

  const filteredClips =
    filterQuery.trim() === ""
      ? clips
      : clips.filter((c) => c.name.toLowerCase().includes(filterQuery.toLowerCase()));

  const setActiveClipId = useCallback(
    async (clipId: string) => {
      projectSetActiveClipId(clipId);
      conversationSetActiveClipId(clipId);
      versionSetActiveClipId(clipId);

      // Load version info for the selected clip
      try {
        const versions = await invoke("version:list_versions", { clipId });
        useVersionStore.getState().loadVersions(clipId, versions.undo, versions.snapshots);
      } catch {
        // version load failed — non-critical
      }

      // Reset animation playback for the selected clip
      const clip = useProjectStore.getState().clips.find((c) => c.id === clipId);
      if (clip) {
        const totalFrames = Math.round(clip.duration * clip.fps);
        useAnimationStore.getState().resetForClip(totalFrames, clip.loop);
      }
    },
    [projectSetActiveClipId, conversationSetActiveClipId, versionSetActiveClipId],
  );

  // #8: Export format from settings store
  const handleExportClip = useCallback(
    async (clipId: string) => {
      const clip = clips.find((c) => c.id === clipId);
      if (!clip) return;
      try {
        const format = useSettingsStore.getState().defaultExportFormat || "anim";
        const result = await invoke("export_clips", {
          clipIds: [clipId],
          targetDir: "", // backend uses project export dir; frontend dispatches dialog
          format,
        });
        useConversationStore
          .getState()
          .addSystemStatus(`Exported "${clip.name}" → ${result.exportedPaths[0] ?? "done"}`);
      } catch (err) {
        useConversationStore
          .getState()
          .addError(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [clips],
  );

  const handleExportAll = useCallback(async () => {
    if (clips.length === 0) return;
    try {
      const format = useSettingsStore.getState().defaultExportFormat || "anim";
      const clipIds = clips.map((c) => c.id);
      const result = await invoke("export_clips", {
        clipIds,
        targetDir: "",
        format,
      });
      useConversationStore
        .getState()
        .addSystemStatus(`Exported ${result.exportedPaths.length} clip(s) to .${format}`);
    } catch (err) {
      useConversationStore
        .getState()
        .addError(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [clips]);

  // Listen for Ctrl+E export event from keyboard shortcut handler
  useEffect(() => {
    const handler = () => handleExportAll();
    window.addEventListener("app:export-clips", handler);
    return () => window.removeEventListener("app:export-clips", handler);
  }, [handleExportAll]);

  // Close context menu on outside click or Escape key
  useEffect(() => {
    if (!contextMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [contextMenu]);

  const handleContextMenu = useCallback((e: React.MouseEvent, clipId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ clipId, x: e.clientX, y: e.clientY });
  }, []);

  const handleDuplicate = useCallback(
    (clipId: string) => {
      const clip = clips.find((c) => c.id === clipId);
      if (!clip) return;
      const newId = generateClipId();
      addClip({
        ...clip,
        id: newId,
        name: `${clip.name} (copy)`,
        metadata: { ...clip.metadata, createdAt: new Date().toISOString() },
      });
      setContextMenu(null);
    },
    [clips, addClip],
  );

  // #11: Inline rename — enter edit mode
  const startRename = useCallback(
    (clipId: string) => {
      const clip = clips.find((c) => c.id === clipId);
      if (!clip) return;
      setRenamingClipId(clipId);
      setRenameValue(clip.name);
      setContextMenu(null);
    },
    [clips],
  );

  // #11: Apply rename
  const applyRename = useCallback(
    (clipId: string) => {
      if (renameValue.trim()) {
        updateClip(clipId, { name: renameValue.trim() });
      }
      setRenamingClipId(null);
      setRenameValue("");
    },
    [renameValue, updateClip],
  );

  // #11: Cancel rename
  const cancelRename = useCallback(() => {
    setRenamingClipId(null);
    setRenameValue("");
  }, []);

  // #11: Inline delete — show confirmation
  const startDelete = useCallback(
    (clipId: string) => {
      setDeletingClipId(clipId);
      setContextMenu(null);
    },
    [],
  );

  // #11: Confirm delete
  const confirmDelete = useCallback(
    (clipId: string) => {
      removeClip(clipId);
      setDeletingClipId(null);
    },
    [removeClip],
  );

  // #11: Cancel delete
  const cancelDelete = useCallback(() => {
    setDeletingClipId(null);
  }, []);

  // Focus rename input when it appears
  useEffect(() => {
    if (renamingClipId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [renamingClipId]);

  return (
    <div className="space-y-4">
      <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">Model</h3>
      {skeleton ? (
        <div className="flex items-center gap-2 p-2 bg-bg-raised rounded-md">
          <Bone className="w-4 h-4 text-text-secondary" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-text-primary">{skeleton.name}</p>
            <p className="text-xs text-text-secondary">
              {skeleton.boneCount} bones · {skeleton.type}
            </p>
          </div>
          <button
            onClick={() => {/* TODO: open model details modal */}}
            className="p-1 text-text-muted hover:text-text-primary transition-colors"
            title="View model details"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <p className="text-sm text-text-secondary">No model loaded</p>
      )}

      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
          Clips
        </h3>
        <div className="flex items-center gap-2">
          {clips.length > 0 && (
            <button
              onClick={() => window.dispatchEvent(new CustomEvent("app:import-file"))}
              className="p-0.5 text-text-muted hover:text-text-primary transition-colors"
              title="Import .anim or .fbx (Ctrl+I)"
            >
              <Upload className="w-3 h-3" />
            </button>
          )}
          {clips.length > 0 && (
            <button
              onClick={() => {
                projectSetActiveClipId(null);
                conversationSetActiveClipId(null);
                versionSetActiveClipId(null);
              }}
              className="p-0.5 text-accent hover:text-accent-bright transition-colors"
              title="New animation"
            >
              <Plus className="w-3 h-3" />
            </button>
          )}
          {clips.length > 0 && (
            <button
              onClick={handleExportAll}
              className="flex items-center gap-1 text-xs text-text-secondary hover:text-text-primary transition-colors"
              title="Export all clips (Ctrl+E)"
            >
              <Download className="w-3 h-3" />
              Export All
            </button>
          )}
        </div>
      </div>

      {/* #7: Clip search/filter — only shown when 3+ clips */}
      {clips.length >= 3 && (
        <input
          type="text"
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
          placeholder="Filter clips..."
          className="bg-bg-raised text-text-primary text-xs px-2 py-1 rounded-md border border-border w-full placeholder:text-text-muted"
        />
      )}

      {clips.length === 0 ? (
        <div className="space-y-2">
          <p className="text-sm text-text-secondary">No animation clips</p>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent("app:import-file"))}
            className="flex items-center gap-1.5 text-xs text-accent hover:text-accent-bright transition-colors"
          >
            <Upload className="w-3 h-3" />
            Import .anim or .fbx (Ctrl+I)
          </button>
        </div>
      ) : (
        <ul className="space-y-1">
          {filteredClips.map((clip) => (
            <li key={clip.id} className="group">
              {/* #11: Inline delete confirmation */}
              {deletingClipId === clip.id ? (
                <div className="flex items-center gap-2 p-2 bg-bg-raised rounded-md text-sm">
                  <span className="text-error flex-1">Delete?</span>
                  <button
                    onClick={() => confirmDelete(clip.id)}
                    className="px-2 py-0.5 text-xs bg-error text-white rounded hover:opacity-90 transition-opacity"
                  >
                    Yes
                  </button>
                  <button
                    onClick={cancelDelete}
                    className="px-2 py-0.5 text-xs bg-bg-hover text-text-secondary rounded hover:text-text-primary transition-colors"
                  >
                    No
                  </button>
                </div>
              ) : (
                <div
                  className="flex items-center"
                  onContextMenu={(e) => handleContextMenu(e, clip.id)}
                >
                  <button
                    onClick={() => setActiveClipId(clip.id)}
                    className={`flex-1 text-left flex items-center gap-2 p-2 rounded-md text-sm transition-colors ${
                      activeClipId === clip.id
                        ? "bg-accent-dim text-text-primary border-l-2 border-accent"
                        : "text-text-secondary hover:bg-bg-raised hover:text-text-primary border-l-2 border-transparent"
                    }`}
                  >
                    <FileAudio className="w-4 h-4 flex-shrink-0" />
                    {/* #11: Inline rename input */}
                    {renamingClipId === clip.id ? (
                      <input
                        ref={renameInputRef}
                        type="text"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") applyRename(clip.id);
                          if (e.key === "Escape") cancelRename();
                          e.stopPropagation();
                        }}
                        onBlur={() => applyRename(clip.id)}
                        onClick={(e) => e.stopPropagation()}
                        className="flex-1 bg-bg-raised text-text-primary text-sm px-1 py-0 rounded border border-accent outline-none min-w-0"
                      />
                    ) : (
                      <span className="truncate">{clip.name}</span>
                    )}
                    <span className="ml-auto text-xs text-text-muted">{clip.duration}s</span>
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleExportClip(clip.id);
                    }}
                    className="p-1.5 text-text-muted hover:text-text-primary opacity-0 group-hover:opacity-100 transition-opacity"
                    title={`Export "${clip.name}" to .anim`}
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Context menu */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="fixed z-50 bg-bg-raised border border-border-active rounded-md shadow-lg py-1 min-w-[140px]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          <button
            onClick={() => handleDuplicate(contextMenu.clipId)}
            className="flex items-center gap-2 w-full px-3 py-1.5 text-sm text-text-primary hover:bg-bg-hover transition-colors"
          >
            <Copy className="w-3.5 h-3.5" /> Duplicate
          </button>
          <button
            onClick={() => startRename(contextMenu.clipId)}
            className="flex items-center gap-2 w-full px-3 py-1.5 text-sm text-text-primary hover:bg-bg-hover transition-colors"
          >
            <Pencil className="w-3.5 h-3.5" /> Rename
          </button>
          <button
            onClick={() => {
              handleExportClip(contextMenu.clipId);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 w-full px-3 py-1.5 text-sm text-text-primary hover:bg-bg-hover transition-colors"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
          <div className="border-t border-border-active my-1" />
          <button
            onClick={() => startDelete(contextMenu.clipId)}
            className="flex items-center gap-2 w-full px-3 py-1.5 text-sm text-error hover:bg-bg-hover transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
        </div>
      )}
    </div>
  );
}
