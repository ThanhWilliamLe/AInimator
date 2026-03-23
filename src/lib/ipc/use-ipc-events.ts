// src/lib/ipc/use-ipc-events.ts
//
// Central IPC event listener hook. Subscribes to all Rust→JS events once
// at app startup and routes payloads to the correct Zustand stores.

import { useEffect } from "react";
import { listen } from "./events";
import { useProjectStore } from "@/stores/project-store";
import { useConversationStore } from "@/stores/conversation-store";
import { useVersionStore } from "@/stores/version-store";
import { useContextStore } from "@/stores/context-store";
import { useAnimationStore } from "@/stores/animation-store";
import type {
  LlmCompletePayload,
  LlmErrorPayload,
  LlmRetryingPayload,
  CliStatusPayload,
  UndoBufferChangedPayload,
  SnapshotChangedPayload,
} from "@/types/ipc";

export function useIpcEvents() {
  useEffect(() => {
    const unlisteners: (() => void)[] = [];
    let cancelled = false;

    async function setup() {
      const pending: (() => void)[] = [];

      // DEV: Initialize event buffer for test bridge
      if (import.meta.env.DEV) {
        (window as any).__testBridge ??= {};
        (window as any).__testBridge.eventBuffer ??= [];
      }

      // DEV: Wrap listen to buffer events for test bridge polling
      const listenAndBuffer: typeof listen = async (event, handler) => {
        return listen(event, (payload) => {
          if (import.meta.env.DEV) {
            (window as any).__testBridge?.eventBuffer?.push({ event, payload });
          }
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (handler as any)(payload);
        });
      };

      // ── llm:complete ──────────────────────────────────────────
      pending.push(
        await listenAndBuffer("llm:complete", (payload: LlmCompletePayload) => {
          const { clipId, result } = payload;
          const convStore = useConversationStore.getState();
          const projStore = useProjectStore.getState();
          const animStore = useAnimationStore.getState();

          convStore.setGenerating(false);

          // Style profile result (analyze-context)
          if (result.schema === "ai-animator-style-v1" && result.styleProfile) {
            const ctxStore = useContextStore.getState();
            ctxStore.setPendingProfile(result.styleProfile);
            ctxStore.setAnalyzing(false);

            // Mark any previous "correcting" cards as superseded
            const activeClip = convStore.activeClipId;
            if (activeClip) {
              const msgs = convStore.messagesByClip[activeClip] ?? [];
              for (const msg of msgs) {
                if (msg.type === "context-confirmation" && msg.status === "correcting") {
                  convStore.updateContextConfirmationStatus(msg.id, "confirmed");
                }
              }
            }

            convStore.addContextConfirmation({
              summary: result.styleProfile.summary,
              tags: result.styleProfile.tags,
              status: "pending",
            });
            return;
          }

          // Patch result — backend returns the pre-merged clip in result.clip
          if (result.schema === "ai-animator-patch-v1") {
            projStore.updateClip(clipId, result.clip);
            const totalFrames = Math.round(result.clip.duration * result.clip.fps);
            animStore.resetForClip(totalFrames, result.clip.loop);
            animStore.play();
            convStore.addResultCard({
              clipId,
              clipName: result.clip.name,
              duration: result.clip.duration,
              frameCount: totalFrames,
              description: result.clip.metadata.description,
              status: "pending",
            });
            return;
          }

          // Full clip result (generate/vary/tweak-full)
          if (result.isNewClip) {
            projStore.addClip(result.clip);
            // Auto-select the new clip
            projStore.setActiveClipId(result.clip.id);
            convStore.setActiveClipId(result.clip.id);
            useVersionStore.getState().setActiveClipId(result.clip.id);
          } else {
            projStore.updateClip(clipId, result.clip);
          }

          // Reset playback and auto-play
          const totalFrames = Math.round(result.clip.duration * result.clip.fps);
          animStore.resetForClip(totalFrames, result.clip.loop);
          animStore.play();

          // Show result card in conversation (Zustand updates are synchronous,
          // so activeClipId is already set for new clips)
          const resultClipId = result.isNewClip ? result.clip.id : clipId;
          useConversationStore.getState().addResultCard({
            clipId: resultClipId,
            clipName: result.clip.name,
            duration: result.clip.duration,
            frameCount: totalFrames,
            description: result.clip.metadata.description,
            status: "pending",
          });
        }),
      );

      // ── llm:error ─────────────────────────────────────────────
      pending.push(
        await listenAndBuffer("llm:error", (payload: LlmErrorPayload) => {
          const convStore = useConversationStore.getState();
          convStore.setGenerating(false);
          // Clear analyzing state if this was a context analysis error
          if (payload.clipId === "context") {
            useContextStore.getState().setAnalyzing(false);
          }
          convStore.addError(
            payload.retriesExhausted
              ? `Generation failed after ${payload.maxAttempts} attempts: ${payload.error}`
              : `Error (attempt ${payload.attempt}/${payload.maxAttempts}): ${payload.error}`,
          );
        }),
      );

      // ── llm:retrying ─────────────────────────────────────────
      pending.push(
        await listenAndBuffer("llm:retrying", (payload: LlmRetryingPayload) => {
          useConversationStore
            .getState()
            .addSystemStatus(
              `Retrying (${payload.attempt}/${payload.maxAttempts}): ${payload.errorSummary}`,
            );
        }),
      );

      // ── llm:streaming-chunk (typing indicator — future use) ──
      pending.push(
        await listenAndBuffer("llm:streaming-chunk", () => {
          // Currently a no-op; reserved for streaming UI indicator
        }),
      );

      // ── cli:status-changed ────────────────────────────────────
      pending.push(
        await listenAndBuffer("cli:status-changed", (payload: CliStatusPayload) => {
          useConversationStore.getState().setConnectionStatus(payload.status);
        }),
      );

      // ── version:undo-buffer-changed ───────────────────────────
      pending.push(
        await listenAndBuffer("version:undo-buffer-changed", (payload: UndoBufferChangedPayload) => {
          useVersionStore.getState().updateUndo(payload.clipId, {
            undoDepth: payload.undoDepth,
            redoDepth: payload.redoDepth,
          });
        }),
      );

      // ── version:snapshot-changed ──────────────────────────────
      pending.push(
        await listenAndBuffer("version:snapshot-changed", (payload: SnapshotChangedPayload) => {
          useVersionStore.getState().setSnapshots(payload.clipId, payload.snapshots);
        }),
      );

      // Guard against React.StrictMode double-mount: if cleanup ran while
      // we were awaiting, tear down all listeners immediately.
      if (cancelled) {
        pending.forEach((u) => u());
        return;
      }
      unlisteners.push(...pending);
    }

    setup();

    return () => {
      cancelled = true;
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, []);
}
