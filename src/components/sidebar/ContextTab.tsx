// src/components/sidebar/ContextTab.tsx
import { useCallback, useState } from "react";
import { useContextStore } from "@/stores/context-store";
import { useConversationStore } from "@/stores/conversation-store";
import { useProjectStore } from "@/stores/project-store";
import { invoke } from "@/lib/ipc/invoke";

export function ContextTab() {
  const styleProfile = useContextStore((s) => s.styleProfile);
  const isStale = useContextStore((s) => s.isStale);
  const isAnalyzing = useContextStore((s) => s.isAnalyzing);
  const referenceClipIds = useContextStore((s) => s.referenceClipIds);
  const addReferenceClip = useContextStore((s) => s.addReferenceClip);
  const removeReferenceClip = useContextStore((s) => s.removeReferenceClip);
  const clips = useProjectStore((s) => s.clips);

  // #17: Local toggle for visually disabling style profile display.
  // NOTE: UI-only — backend still includes the style profile in prompts.
  // TODO: Move to context store and thread through prompt pipeline for full disable.
  const [styleEnabled, setStyleEnabled] = useState(true);

  const handleReanalyze = useCallback(async () => {
    if (referenceClipIds.length === 0) return;
    try {
      useContextStore.getState().setAnalyzing(true);
      useConversationStore.getState().setGenerating(true);
      await invoke("analyze_context", { clipIds: referenceClipIds });
      // Result arrives via llm:complete event → handled in useIpcEvents
    } catch (err) {
      useContextStore.getState().setAnalyzing(false);
      useConversationStore.getState().setGenerating(false);
      useConversationStore
        .getState()
        .addError(`Re-analyze failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [referenceClipIds]);

  const handleAddClip = useCallback(
    (clipId: string) => {
      addReferenceClip(clipId);
      invoke("update_context_references", {
        clipIds: [...useContextStore.getState().referenceClipIds],
      }).catch(() => {
        // non-critical — reference list is JS-authoritative
      });
    },
    [addReferenceClip],
  );

  const handleRemoveClip = useCallback(
    (clipId: string) => {
      removeReferenceClip(clipId);
      const updated = useContextStore.getState().referenceClipIds;
      invoke("update_context_references", { clipIds: updated }).catch(() => {});
    },
    [removeReferenceClip],
  );

  // Clips available for adding as references (not already in the reference list)
  const availableClips = clips.filter((c) => !referenceClipIds.includes(c.id));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
          Style Profile
        </h3>
        {styleProfile && (
          <button
            onClick={() => setStyleEnabled((v) => !v)}
            className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
              styleEnabled ? "bg-accent" : "bg-bg-hover"
            }`}
            title={styleEnabled ? "Pause style profile" : "Enable style profile"}
          >
            <span
              className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                styleEnabled ? "translate-x-3.5" : "translate-x-0.5"
              }`}
            />
          </button>
        )}
      </div>
      {!styleEnabled && styleProfile && <p className="text-xs text-text-muted">Style paused</p>}
      {styleProfile ? (
        <div
          className={`p-3 bg-bg-raised rounded-md space-y-2 ${!styleEnabled ? "opacity-40" : ""}`}
        >
          {isStale && styleEnabled && (
            <p className="text-xs text-warning">Context outdated — re-analyze to update</p>
          )}
          <div className="flex flex-wrap gap-1">
            {styleProfile.tags.map((tag) => (
              <span
                key={tag}
                className={`text-xs px-2 py-0.5 rounded-full ${
                  isStale || !styleEnabled
                    ? "bg-bg-hover text-text-secondary"
                    : "bg-bg-hover text-text-primary"
                }`}
              >
                {tag}
              </span>
            ))}
          </div>
          <p className={`text-sm ${!styleEnabled ? "text-text-muted" : "text-text-secondary"}`}>
            {styleProfile.summary}
          </p>
          {Object.keys(styleProfile.metrics).length > 0 && (
            <div className="space-y-1 pt-1 border-t border-border-active">
              {Object.entries(styleProfile.metrics).map(([key, value]) => (
                <div key={key} className="flex justify-between text-xs">
                  <span className={!styleEnabled ? "text-text-muted" : "text-text-secondary"}>
                    {key}
                  </span>
                  <span className={!styleEnabled ? "text-text-muted" : "text-text-secondary"}>
                    {value}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-text-secondary">
          No style profile. Add reference clips and analyze.
        </p>
      )}

      <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
        Reference Clips ({referenceClipIds.length}/5)
      </h3>
      {referenceClipIds.length === 0 ? (
        <p className="text-sm text-text-secondary">No reference clips selected</p>
      ) : (
        <ul className="space-y-1">
          {referenceClipIds.map((id) => {
            const clip = clips.find((c) => c.id === id);
            return (
              <li
                key={id}
                className="flex items-center justify-between p-2 bg-bg-raised rounded text-sm"
              >
                <span className="text-text-primary truncate">{clip?.name ?? id}</span>
                <button
                  onClick={() => handleRemoveClip(id)}
                  className="text-text-secondary hover:text-text-primary text-xs ml-2"
                  title="Remove from references"
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {availableClips.length > 0 && referenceClipIds.length < 5 && (
        <div>
          <h4 className="text-xs text-text-muted mb-1">Add clip:</h4>
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {availableClips.map((clip) => (
              <button
                key={clip.id}
                onClick={() => handleAddClip(clip.id)}
                className="w-full text-left px-2 py-1 text-xs text-text-secondary hover:text-text-primary hover:bg-bg-raised rounded transition-colors truncate"
              >
                + {clip.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <button
        onClick={handleReanalyze}
        className="w-full px-3 py-1.5 text-sm bg-bg-raised hover:bg-bg-hover rounded-md text-text-primary transition-colors disabled:opacity-50"
        disabled={referenceClipIds.length === 0 || isAnalyzing}
      >
        {isAnalyzing ? "Analyzing..." : isStale ? "Re-analyze" : "Analyze Style"}
      </button>
    </div>
  );
}
