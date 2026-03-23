// src/components/conversation/ConversationPanel.tsx
import { useRef, useEffect, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { Plus } from "lucide-react";
import { useConversationStore, selectMessages } from "@/stores/conversation-store";
import { useProjectStore } from "@/stores/project-store";
import { useContextStore } from "@/stores/context-store";
import { useUIStore } from "@/stores/ui-store";
import { useVersionStore } from "@/stores/version-store";
import { invoke } from "@/lib/ipc/invoke";
import { clipId as generateClipId } from "@/lib/entity-id";
import { SessionHeader } from "./SessionHeader";
import { ChatMessage } from "./ChatMessage";
import { ResultCard } from "./ResultCard";
import { ContextConfirmationCard } from "./ContextConfirmationCard";
import { ChatInput } from "./ChatInput";
import { TypingIndicator } from "./TypingIndicator";
import { PromptSuggestions } from "./PromptSuggestions";

export function ConversationPanel() {
  const messages = useConversationStore(useShallow(selectMessages));
  const isGenerating = useConversationStore((s) => s.isGenerating);
  const activeClipId = useConversationStore((s) => s.activeClipId);
  const addUserMessage = useConversationStore((s) => s.addUserMessage);
  const setGenerating = useConversationStore((s) => s.setGenerating);
  const updateResultCardStatus = useConversationStore((s) => s.updateResultCardStatus);
  const clearMessages = useConversationStore((s) => s.clearMessages);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pendingNewClipIdRef = useRef<string | null>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo?.({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length]);

  const skeleton = useProjectStore((s) => s.skeleton);
  const skeletonId = useProjectStore((s) => s.skeletonId);
  const clips = useProjectStore((s) => s.clips);
  const projectActiveClipId = useProjectStore((s) => s.activeClipId);
  const promptQueueLength = useConversationStore((s) => s.promptQueue.length);
  const inputDisabled = !skeleton;
  const currentClipForIndicator = projectActiveClipId
    ? (clips.find((c) => c.id === projectActiveClipId) ?? null)
    : null;
  const hasActiveStyle = useContextStore((s) => s.styleProfile !== null);

  const processPrompt = useCallback(
    async (message: string) => {
      // isGenerating is set by caller (handleSend or queue-drain effect)
      setGenerating(true);

      try {
        // Check if we're in a context correction flow
        const allMsgs = useConversationStore.getState().messagesByClip;
        const clipId = useConversationStore.getState().activeClipId;
        const currentMsgs = clipId ? (allMsgs[clipId] ?? []) : [];
        const correctingMsg = currentMsgs.find(
          (m) => m.type === "context-confirmation" && m.status === "correcting",
        );

        if (correctingMsg) {
          // Route as context correction — result arrives via llm:complete event
          try {
            const refClipIds = useContextStore.getState().referenceClipIds;
            useContextStore.getState().setAnalyzing(true);
            await invoke("analyze_context", {
              clipIds: refClipIds,
              correction: message,
            });
          } catch (err) {
            useContextStore.getState().setAnalyzing(false);
            useConversationStore
              .getState()
              .addError(
                `Context correction failed: ${err instanceof Error ? err.message : String(err)}`,
              );
          } finally {
            setGenerating(false);
          }
          return;
        }

        const currentClip = clips.find((c) => c.id === projectActiveClipId);

        if (currentClip) {
          // Existing clip → tweak
          await invoke("tweak_animation", {
            clipId: currentClip.id,
            prompt: message,
            currentClipData: currentClip,
          });
        } else {
          // No active clip → generate new
          const clipName =
            message
              .slice(0, 40)
              .replace(/[^a-zA-Z0-9\s-]/g, "")
              .trim()
              .replace(/\s+/g, "-")
              .toLowerCase() || "animation";
          // Use pre-assigned clipId from handleSend if available
          const clipId = pendingNewClipIdRef.current ?? generateClipId();
          pendingNewClipIdRef.current = null;
          await invoke("generate_animation", {
            clipId,
            clipName,
            prompt: message,
            skeletonId: skeletonId ?? skeleton!.name,
          });
        }
        // Result arrives via llm:complete event → handled in useIpcEvents
      } catch (err) {
        setGenerating(false);
        useConversationStore
          .getState()
          .addError(`Failed to send: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [setGenerating, clips, projectActiveClipId, skeleton, skeletonId],
  );

  const handleSend = useCallback(
    (message: string) => {
      // If no active clip, we're in "new generation" mode — pre-assign a clipId
      // so the user message is stored in the correct conversation thread
      const currentActive = useProjectStore.getState().activeClipId;
      if (!currentActive) {
        const newClipId = generateClipId();
        useConversationStore.getState().setActiveClipId(newClipId);
        // Store the pre-assigned clipId for processPrompt to use
        pendingNewClipIdRef.current = newClipId;
      }

      addUserMessage(message);
      // Check isGenerating atomically — if already generating, queue instead
      const store = useConversationStore.getState();
      if (store.isGenerating) {
        store.enqueuePrompt(message);
        store.addSystemStatus("Prompt queued — will run when current generation finishes");
      } else {
        // Set generating synchronously BEFORE async processPrompt to prevent race
        setGenerating(true);
        processPrompt(message);
      }
    },
    [addUserMessage, processPrompt, setGenerating],
  );

  // Process queued prompts when generation completes
  useEffect(() => {
    if (isGenerating) return;
    const next = useConversationStore.getState().dequeuePrompt();
    if (next) {
      processPrompt(next);
    }
  }, [isGenerating, processPrompt]);

  const handleAccept = useCallback(
    async (clipId: string, messageId: string) => {
      updateResultCardStatus(messageId, "accepted");
      const clip = useProjectStore.getState().clips.find((c) => c.id === clipId);
      if (clip) {
        try {
          await invoke("save_clip", { clipId, clipData: clip });
          useConversationStore.getState().addSystemStatus(`Clip "${clip.name}" saved to project`);
        } catch (err) {
          useConversationStore
            .getState()
            .addError(
              `Warning: clip accepted but save failed: ${err instanceof Error ? err.message : String(err)}`,
            );
        }
      }
    },
    [updateResultCardStatus],
  );

  const handleVary = useCallback(
    async (clipId: string) => {
      setGenerating(true);
      try {
        const clip = useProjectStore.getState().clips.find((c) => c.id === clipId);
        await invoke("vary_animation", {
          sourceClipId: clipId,
          prompt: "Generate a variation",
          newClipName: `${clip?.name ?? "clip"}-var`,
        });
      } catch (err) {
        setGenerating(false);
        useConversationStore
          .getState()
          .addError(`Vary failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [setGenerating],
  );

  const handleCompare = useCallback((clipId: string) => {
    useUIStore.getState().setViewportMode("compare");
    useUIStore.getState().setCompareClipId(clipId);
  }, []);

  const handleReject = useCallback(
    (clipId: string, messageId: string) => {
      updateResultCardStatus(messageId, "rejected");
      useProjectStore.getState().removeClip(clipId);
    },
    [updateResultCardStatus],
  );

  const updateContextConfirmationStatus = useConversationStore(
    (s) => s.updateContextConfirmationStatus,
  );

  const handleConfirmContext = useCallback(
    async (messageId: string) => {
      const ctxStore = useContextStore.getState();
      const pending = ctxStore.pendingProfile;
      if (!pending) return;

      updateContextConfirmationStatus(messageId, "confirmed");
      ctxStore.confirmPending();

      try {
        await invoke("confirm_context", {
          styleProfile: pending,
          referenceClipIds: ctxStore.referenceClipIds,
        });
      } catch (err) {
        useConversationStore
          .getState()
          .addError(
            `Warning: context confirmed locally but save failed: ${err instanceof Error ? err.message : String(err)}`,
          );
      }
    },
    [updateContextConfirmationStatus],
  );

  const handleCorrectContext = useCallback(
    async (messageId: string) => {
      updateContextConfirmationStatus(messageId, "correcting");
      // The ChatInput will be used for the correction message.
      // When sent, we intercept and route to analyze_context with correction.
    },
    [updateContextConfirmationStatus],
  );

  const handleClearChat = useCallback(async () => {
    clearMessages();
    useConversationStore.getState().clearQueue();
    if (activeClipId) {
      try {
        await invoke("clear_session", { clipId: activeClipId });
      } catch {
        // Clear failed — chat still cleared locally
      }
    }
  }, [clearMessages, activeClipId]);

  const clearActiveClip = useCallback(() => {
    useProjectStore.getState().setActiveClipId(null);
    useConversationStore.getState().setActiveClipId(null);
    useVersionStore.getState().setActiveClipId(null);
    // Re-focus the chat input for immediate typing
    setTimeout(() => chatInputRef.current?.focus(), 0);
  }, []);

  return (
    <div className="flex flex-col h-full bg-bg-deep">
      <SessionHeader onClearChat={handleClearChat} />
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-5 bg-bg-inset">
        {messages.length === 0 && (
          <div className="text-center mt-8">
            <p className="text-sm text-text-muted">
              {skeleton ? "Type a prompt to generate an animation" : "Import a model to start"}
            </p>
            {skeleton && !currentClipForIndicator && <PromptSuggestions onSelect={handleSend} />}
          </div>
        )}
        {messages.map((msg) => {
          if (msg.type === "result-card") {
            return (
              <ResultCard
                key={msg.id}
                clipName={msg.clipName}
                duration={msg.duration}
                frameCount={msg.frameCount}
                description={msg.description}
                status={msg.status}
                onAccept={() => handleAccept(msg.clipId, msg.id)}
                onVary={() => handleVary(msg.clipId)}
                onCompare={() => handleCompare(msg.clipId)}
                onReject={() => handleReject(msg.clipId, msg.id)}
              />
            );
          }
          if (msg.type === "context-confirmation") {
            return (
              <ContextConfirmationCard
                key={msg.id}
                summary={msg.summary}
                tags={msg.tags}
                status={msg.status}
                onConfirm={() => handleConfirmContext(msg.id)}
                onCorrect={() => handleCorrectContext(msg.id)}
              />
            );
          }
          return <ChatMessage key={msg.id} message={msg} />;
        })}
        {isGenerating && <TypingIndicator />}
      </div>
      {skeleton && (
        <div className="px-4 py-1.5 border-t border-border flex items-center gap-2">
          <span className="text-xs text-text-secondary">
            {currentClipForIndicator ? (
              <>
                Tweaking <span className="text-text-primary">{currentClipForIndicator.name}</span>
              </>
            ) : (
              "New generation"
            )}
          </span>
          {currentClipForIndicator && (
            <button
              onClick={clearActiveClip}
              className="flex items-center gap-1 text-xs text-accent hover:text-accent-bright transition-colors"
              title="Deselect clip and start a new animation"
            >
              <Plus className="w-3 h-3" />
              New
            </button>
          )}
          {hasActiveStyle && (
            <span className="text-xs text-emerald-500/80 ml-auto">Style active</span>
          )}
        </div>
      )}
      {promptQueueLength > 0 && (
        <div className="px-4 py-1 border-t border-border">
          <span className="text-xs text-warning/80">
            {promptQueueLength} queued {promptQueueLength === 1 ? "prompt" : "prompts"}
          </span>
        </div>
      )}
      <ChatInput ref={chatInputRef} onSend={handleSend} disabled={inputDisabled} />
    </div>
  );
}
