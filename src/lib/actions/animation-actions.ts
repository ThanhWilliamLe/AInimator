// src/lib/actions/animation-actions.ts
//
// Shared action handlers for animation operations.
// Used by both keyboard shortcuts and menu event listeners
// to avoid duplicating store update logic.

import { useProjectStore } from "@/stores/project-store";
import { useAnimationStore } from "@/stores/animation-store";
import { useVersionStore } from "@/stores/version-store";
import { useConversationStore } from "@/stores/conversation-store";
import { invoke } from "@/lib/ipc/invoke";

/** Undo the last clip change. Shows feedback if nothing to undo. */
export function performUndo(): void {
  const clipId = useProjectStore.getState().activeClipId;
  if (!clipId) return;
  const undoDepth = useVersionStore.getState().undoByClip[clipId]?.undoDepth ?? 0;
  if (undoDepth === 0) {
    useConversationStore.getState().addSystemStatus("Nothing to undo");
    return;
  }
  invoke("version:undo", { clipId })
    .then((result) => {
      if (result) {
        useProjectStore.getState().updateClip(clipId, result.clip);
        const totalFrames = Math.round(result.clip.duration * result.clip.fps);
        useAnimationStore.getState().resetForClip(totalFrames, result.clip.loop);
        useVersionStore.getState().updateUndo(clipId, {
          undoDepth: result.undoDepth,
          redoDepth: result.redoDepth,
        });
      }
    })
    .catch((err: unknown) => {
      if (import.meta.env.DEV) console.warn("Undo failed:", err);
    });
}

/** Redo the last undone clip change. Shows feedback if nothing to redo. */
export function performRedo(): void {
  const clipId = useProjectStore.getState().activeClipId;
  if (!clipId) return;
  const redoDepth = useVersionStore.getState().undoByClip[clipId]?.redoDepth ?? 0;
  if (redoDepth === 0) {
    useConversationStore.getState().addSystemStatus("Nothing to redo");
    return;
  }
  invoke("version:redo", { clipId })
    .then((result) => {
      if (result) {
        useProjectStore.getState().updateClip(clipId, result.clip);
        const totalFrames = Math.round(result.clip.duration * result.clip.fps);
        useAnimationStore.getState().resetForClip(totalFrames, result.clip.loop);
        useVersionStore.getState().updateUndo(clipId, {
          undoDepth: result.undoDepth,
          redoDepth: result.redoDepth,
        });
      }
    })
    .catch((err: unknown) => {
      if (import.meta.env.DEV) console.warn("Redo failed:", err);
    });
}

/** Toggle play/pause. */
export function togglePlay(): void {
  useAnimationStore.getState().togglePlay();
}

/** Step animation forward one frame. */
export function stepForward(): void {
  const { currentFrame, totalFrames, setFrame } = useAnimationStore.getState();
  setFrame(Math.min(totalFrames, currentFrame + 1));
}

/** Step animation back one frame. */
export function stepBack(): void {
  const { currentFrame, setFrame } = useAnimationStore.getState();
  setFrame(Math.max(0, currentFrame - 1));
}
