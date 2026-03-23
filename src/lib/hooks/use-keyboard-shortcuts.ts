// src/lib/hooks/use-keyboard-shortcuts.ts
//
// Global keyboard shortcut handler.
// Ctrl+Z → undo, Ctrl+Shift+Z → redo, Space → play/pause,
// Left/Right → step frame, Ctrl+N/O/I → project lifecycle.
// Ctrl+Enter / Enter → accept pending result, Escape → reject pending result.
// Ctrl+Shift+N → clear active clip (new generation).

import { useEffect } from "react";
import {
  performUndo,
  performRedo,
  togglePlay,
  stepForward,
  stepBack,
} from "@/lib/actions/animation-actions";
import { useConversationStore } from "@/stores/conversation-store";
import { useProjectStore } from "@/stores/project-store";
import { useVersionStore } from "@/stores/version-store";
import { invoke } from "@/lib/ipc/invoke";
import type { ResultCardMessage } from "@/types/conversation";

/** Find the most recent result-card message with status "pending" across the active clip. */
function findLatestPendingResultCard(): ResultCardMessage | null {
  const state = useConversationStore.getState();
  const clipId = state.activeClipId;
  if (!clipId) return null;
  const msgs = state.messagesByClip[clipId] ?? [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.type === "result-card" && m.status === "pending") return m;
  }
  return null;
}

export function useKeyboardShortcuts() {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Don't intercept when typing in inputs or textareas
      const tag = (e.target as HTMLElement)?.tagName;
      const isInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      // Ctrl+Shift+N — Clear active clip (new generation)
      if (e.ctrlKey && e.shiftKey && (e.key === "N" || e.key === "n")) {
        e.preventDefault();
        useProjectStore.getState().setActiveClipId(null);
        useConversationStore.getState().setActiveClipId(null);
        useVersionStore.getState().setActiveClipId(null);
        return;
      }

      // Ctrl+Enter — Accept most recent pending result card
      if (e.ctrlKey && !e.shiftKey && e.key === "Enter") {
        if (isInput) {
          // Ctrl+Enter in input might be used for send; only handle outside inputs
          return;
        }
        e.preventDefault();
        const card = findLatestPendingResultCard();
        if (card) {
          acceptResultCard(card);
        }
        return;
      }

      // Enter — Accept most recent pending result card (only outside inputs)
      if (e.key === "Enter" && !e.ctrlKey && !e.shiftKey && !e.altKey && !isInput) {
        const card = findLatestPendingResultCard();
        if (card) {
          e.preventDefault();
          acceptResultCard(card);
        }
        return;
      }

      // Escape — Reject most recent pending result card (skip if modal/overlay UI is active)
      if (e.key === "Escape") {
        // Don't reject if a context menu, dialog, or other overlay is open
        const hasOverlay = document.querySelector('[role="dialog"], [data-context-menu]');
        if (hasOverlay) return; // let the overlay handle Escape
        if (isInput) return; // let native behavior work in text fields
        const card = findLatestPendingResultCard();
        if (card) {
          e.preventDefault();
          useConversationStore.getState().updateResultCardStatus(card.id, "rejected");
          useProjectStore.getState().removeClip(card.clipId);
        }
        return;
      }

      // Ctrl+Z — Undo
      if (e.ctrlKey && !e.shiftKey && e.key === "z") {
        if (isInput) return; // let native undo work in text fields
        e.preventDefault();
        performUndo();
        return;
      }

      // Ctrl+Shift+Z — Redo
      if (e.ctrlKey && e.shiftKey && e.key === "Z") {
        if (isInput) return;
        e.preventDefault();
        performRedo();
        return;
      }

      // Space — Play/Pause (only outside inputs)
      if (e.key === " " && !e.ctrlKey && !e.shiftKey && !isInput) {
        e.preventDefault();
        togglePlay();
        return;
      }

      // Left Arrow — Step back one frame
      if (e.key === "ArrowLeft" && !e.ctrlKey && !isInput) {
        e.preventDefault();
        stepBack();
        return;
      }

      // Right Arrow — Step forward one frame
      if (e.key === "ArrowRight" && !e.ctrlKey && !isInput) {
        e.preventDefault();
        stepForward();
        return;
      }

      // Ctrl+N — New Project
      if (e.ctrlKey && !e.shiftKey && e.key === "n") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("app:new-project"));
        return;
      }

      // Ctrl+O — Open Project
      if (e.ctrlKey && !e.shiftKey && e.key === "o") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("app:open-project"));
        return;
      }

      // Ctrl+I — Import file
      if (e.ctrlKey && !e.shiftKey && e.key === "i") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("app:import-file"));
        return;
      }

      // Ctrl+E — Export clips
      if (e.ctrlKey && !e.shiftKey && e.key === "e") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("app:export-clips"));
        return;
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
}

/** Accept a pending result card: update status and save the clip. */
async function acceptResultCard(card: ResultCardMessage): Promise<void> {
  useConversationStore.getState().updateResultCardStatus(card.id, "accepted");
  const clip = useProjectStore.getState().clips.find((c) => c.id === card.clipId);
  if (clip) {
    try {
      await invoke("save_clip", { clipId: card.clipId, clipData: clip });
      useConversationStore.getState().addSystemStatus(`Clip "${clip.name}" saved to project`);
    } catch (err) {
      useConversationStore
        .getState()
        .addError(
          `Warning: clip accepted but save failed: ${err instanceof Error ? err.message : String(err)}`,
        );
    }
  }
}
