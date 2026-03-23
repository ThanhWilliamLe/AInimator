// src/components/layout/FBXAnimationDialog.tsx
import { useState, useCallback, useEffect, useRef } from "react";
import { X, Check, Film } from "lucide-react";
import type * as THREE from "three";

export interface FBXAnimationDialogProps {
  animations: THREE.AnimationClip[];
  onImportSelected: (clips: THREE.AnimationClip[]) => void;
  onCancel: () => void;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s.toFixed(1)}s`;
}

export function FBXAnimationDialog({
  animations,
  onImportSelected,
  onCancel,
}: FBXAnimationDialogProps) {
  // S-1: Guard against empty animations — default to first only if it exists
  const [selected, setSelected] = useState<Set<number>>(new Set(animations.length > 0 ? [0] : []));
  // S-5: Track focused option for arrow-key navigation
  const [focusedIndex, setFocusedIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const toggleClip = useCallback((index: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  }, []);

  const handleImportSelected = useCallback(() => {
    const clips = animations.filter((_, i) => selected.has(i));
    if (clips.length > 0) {
      onImportSelected(clips);
    }
  }, [animations, selected, onImportSelected]);

  const handleImportAll = useCallback(() => {
    onImportSelected(animations);
  }, [animations, onImportSelected]);

  // I-3: Focus trap + Escape key
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    // Auto-focus the dialog on mount
    dialog.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
        return;
      }

      // Focus trap: cycle Tab within dialog
      // Filter to elements with tabIndex >= 0 to exclude roving tabindex options
      if (e.key === "Tab") {
        const focusable = Array.from(
          dialog.querySelectorAll<HTMLElement>("button, [tabindex]"),
        ).filter((el) => el.tabIndex >= 0);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  // S-5: Arrow-key navigation for listbox options
  const handleListKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = Math.min(animations.length - 1, focusedIndex + 1);
        setFocusedIndex(next);
        optionRefs.current[next]?.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const prev = Math.max(0, focusedIndex - 1);
        setFocusedIndex(prev);
        optionRefs.current[prev]?.focus();
      } else if (e.key === " ") {
        e.preventDefault();
        toggleClip(focusedIndex);
      }
    },
    [animations.length, focusedIndex, toggleClip],
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-bg-deep/60 backdrop-blur-sm"
      onClick={onCancel}
    >
      {/* I-3: role="dialog" + aria-modal + focus trap ref */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fbx-dialog-title"
        tabIndex={-1}
        className="bg-bg-raised border border-border-active rounded-xl shadow-lg w-full max-w-md mx-4 outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-text-muted" />
            <h2 id="fbx-dialog-title" className="text-sm font-medium text-text-primary">
              Select Animation Clips
            </h2>
          </div>
          <button
            onClick={onCancel}
            className="p-1 hover:bg-bg-hover rounded text-text-muted hover:text-text-primary transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clip list */}
        <div className="px-4 py-3 max-h-64 overflow-y-auto">
          <p className="text-xs text-text-muted mb-2">
            This FBX file contains {animations.length} animation clip
            {animations.length !== 1 ? "s" : ""}:
          </p>
          <ul
            className="space-y-1"
            role="listbox"
            aria-label="Animation clips"
            aria-activedescendant={`clip-option-${focusedIndex}`}
            onKeyDown={handleListKeyDown}
          >
            {animations.map((clip, i) => (
              <li key={i}>
                <button
                  ref={(el) => {
                    optionRefs.current[i] = el;
                  }}
                  id={`clip-option-${i}`}
                  role="option"
                  aria-selected={selected.has(i)}
                  tabIndex={i === focusedIndex ? 0 : -1}
                  onClick={() => {
                    setFocusedIndex(i);
                    toggleClip(i);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded text-sm transition-colors ${
                    selected.has(i)
                      ? "bg-bg-hover text-text-primary border-l-2 border-accent"
                      : "text-text-secondary hover:bg-bg-hover/50 hover:text-text-primary border-l-2 border-transparent"
                  }`}
                >
                  <span
                    className={`flex-shrink-0 w-4 h-4 rounded border flex items-center justify-center ${
                      selected.has(i) ? "bg-blue-600 border-blue-500" : "border-border-active"
                    }`}
                  >
                    {selected.has(i) && <Check className="w-3 h-3 text-white" />}
                  </span>
                  <span className="flex-1 text-left truncate">{clip.name || `Clip ${i + 1}`}</span>
                  <span className="text-xs text-text-muted">{formatDuration(clip.duration)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-border">
          <button
            onClick={onCancel}
            className="px-3 py-1.5 text-sm text-text-secondary hover:text-text-primary transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleImportAll}
            className="px-3 py-1.5 text-sm bg-bg-hover hover:bg-bg-surface text-text-primary rounded transition-colors"
          >
            Import All
          </button>
          <button
            onClick={handleImportSelected}
            disabled={selected.size === 0}
            className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-500 disabled:bg-bg-hover disabled:text-text-muted text-white rounded transition-colors"
          >
            Import Selected ({selected.size})
          </button>
        </div>
      </div>
    </div>
  );
}
