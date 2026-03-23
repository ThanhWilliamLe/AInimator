// src/lib/hooks/use-menu-events.ts
//
// Listens for Tauri events emitted by native menu items and bridges them
// into the same actions that the keyboard-shortcut handler uses.
// Uses shared action functions to avoid duplication.

import { useEffect } from "react";
import { performUndo, performRedo, togglePlay, stepForward, stepBack } from "@/lib/actions/animation-actions";

/** Menu items that map directly to CustomEvent dispatches. */
const DOM_EVENT_ITEMS = [
  "app:new-project",
  "app:open-project",
  "app:import-file",
  "app:export-clips",
  "app:reset-camera",
] as const;

/** Menu items that map to shared action functions. */
const ACTION_ITEMS: Record<string, () => void> = {
  "app:undo": performUndo,
  "app:redo": performRedo,
  "app:toggle-play": togglePlay,
  "app:step-forward": stepForward,
  "app:step-back": stepBack,
};

export function useMenuEventListener() {
  useEffect(() => {
    // Guard: Tauri event API only available in desktop runtime
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return;
    }

    let cancelled = false;
    const cleanups: Array<() => void> = [];

    (async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        if (cancelled) return;

        // DOM event items → dispatch CustomEvent
        for (const name of DOM_EVENT_ITEMS) {
          const unlisten = await listen(name, () => {
            window.dispatchEvent(new CustomEvent(name));
          });
          if (cancelled) { unlisten(); return; }
          cleanups.push(unlisten);
        }

        // Action items → call shared action functions
        for (const [eventName, action] of Object.entries(ACTION_ITEMS)) {
          const unlisten = await listen(eventName, action);
          if (cancelled) { unlisten(); return; }
          cleanups.push(unlisten);
        }
      } catch {
        // Tauri event API not available (dev/test) — silently skip
      }
    })();

    return () => {
      cancelled = true;
      for (const fn of cleanups) fn();
    };
  }, []);
}
