// src/stores/__tests__/context-correction-flow.test.ts
// Q-M2: Context correction integration test — tests the full context correction
// flow through conversation store + context store + IPC routing
import { describe, it, expect, beforeEach, vi } from "vitest";
import { useConversationStore, selectMessages } from "../conversation-store";
import { useContextStore } from "../context-store";
import { useProjectStore } from "../project-store";
import { registerMockHandler, clearMockHandlers } from "@/lib/ipc/invoke";
import { invoke } from "@/lib/ipc/invoke";
const CLIP_ID = "c_ctx1";

describe("Context Correction Flow (Q-M2)", () => {
  beforeEach(() => {
    useConversationStore.setState(useConversationStore.getInitialState());
    useContextStore.getState().reset();
    useProjectStore.setState(useProjectStore.getInitialState());
    clearMockHandlers();
  });

  it("routes message to analyze_context when context-confirmation status is 'correcting'", async () => {
    const analyzeSpy = vi.fn().mockResolvedValue({ requestId: "req_1" });
    registerMockHandler("analyze_context", analyzeSpy);

    // Setup: active clip, reference clips, and a correcting context-confirmation message
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useContextStore.getState().addReferenceClip("c_ref1");
    useContextStore.getState().addReferenceClip("c_ref2");

    // Add a context confirmation in "correcting" state
    useConversationStore.getState().addContextConfirmation({
      summary: "Floaty arcs",
      tags: ["floaty"],
      status: "correcting",
    });

    // Simulate the handleSend logic from ConversationPanel
    const message = "Make it snappier, not floaty";
    const store = useConversationStore.getState();
    store.addUserMessage(message);
    store.setGenerating(true);

    const allMsgs = useConversationStore.getState().messagesByClip;
    const currentMsgs = allMsgs[CLIP_ID] ?? [];
    const correctingMsg = currentMsgs.find(
      (m) => m.type === "context-confirmation" && m.status === "correcting",
    );

    expect(correctingMsg).toBeDefined();

    // Route as context correction
    const refClipIds = useContextStore.getState().referenceClipIds;
    useContextStore.getState().setAnalyzing(true);
    await invoke("analyze_context", {
      clipIds: refClipIds,
      correction: message,
    });

    expect(analyzeSpy).toHaveBeenCalledWith({
      clipIds: ["c_ref1", "c_ref2"],
      correction: "Make it snappier, not floaty",
    });
    expect(useContextStore.getState().isAnalyzing).toBe(true);
  });

  it("resets isGenerating after context correction completes successfully", async () => {
    registerMockHandler("analyze_context", async () => ({ requestId: "req_1" }));

    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useContextStore.getState().addReferenceClip("c_ref1");

    useConversationStore.getState().addContextConfirmation({
      summary: "Test",
      tags: [],
      status: "correcting",
    });

    useConversationStore.getState().setGenerating(true);

    // Simulate the try/finally pattern from ConversationPanel.handleSend
    try {
      useContextStore.getState().setAnalyzing(true);
      await invoke("analyze_context", {
        clipIds: ["c_ref1"],
        correction: "fix it",
      });
    } finally {
      useConversationStore.getState().setGenerating(false);
    }

    expect(useConversationStore.getState().isGenerating).toBe(false);
  });

  it("resets isGenerating and shows error when context correction fails", async () => {
    registerMockHandler("analyze_context", async () => {
      throw new Error("LLM timeout");
    });

    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useContextStore.getState().addReferenceClip("c_ref1");

    useConversationStore.getState().addContextConfirmation({
      summary: "Test",
      tags: [],
      status: "correcting",
    });

    useConversationStore.getState().setGenerating(true);

    // Simulate the error handling from ConversationPanel.handleSend
    try {
      useContextStore.getState().setAnalyzing(true);
      await invoke("analyze_context", {
        clipIds: ["c_ref1"],
        correction: "correction text",
      });
    } catch (err) {
      useContextStore.getState().setAnalyzing(false);
      useConversationStore
        .getState()
        .addError(`Context correction failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      useConversationStore.getState().setGenerating(false);
    }

    expect(useConversationStore.getState().isGenerating).toBe(false);
    expect(useContextStore.getState().isAnalyzing).toBe(false);

    const msgs = selectMessages(useConversationStore.getState());
    const errorMsg = msgs.find((m) => m.type === "error");
    expect(errorMsg).toBeDefined();
    expect(errorMsg?.type === "error" && errorMsg.content).toContain("LLM timeout");
  });

  it("does not route to analyze_context when no correcting message exists", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);

    // Add a confirmed context (not correcting)
    useConversationStore.getState().addContextConfirmation({
      summary: "Test",
      tags: [],
      status: "confirmed",
    });

    const allMsgs = useConversationStore.getState().messagesByClip;
    const currentMsgs = allMsgs[CLIP_ID] ?? [];
    const correctingMsg = currentMsgs.find(
      (m) => m.type === "context-confirmation" && m.status === "correcting",
    );

    // No correcting message means normal flow, not context correction
    expect(correctingMsg).toBeUndefined();
  });

  it("transitions context-confirmation through pending -> correcting -> (new analysis)", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);

    // Step 1: Add pending context confirmation
    useConversationStore.getState().addContextConfirmation({
      summary: "Floaty arcs",
      tags: ["floaty"],
      status: "pending",
    });

    let msgs = selectMessages(useConversationStore.getState());
    expect(msgs[0].type === "context-confirmation" && msgs[0].status).toBe("pending");

    // Step 2: User clicks "correct" -> status changes to "correcting"
    const msgId = msgs[0].id;
    useConversationStore.getState().updateContextConfirmationStatus(msgId, "correcting");

    msgs = selectMessages(useConversationStore.getState());
    expect(msgs[0].type === "context-confirmation" && msgs[0].status).toBe("correcting");

    // Step 3: At this point, next user message should trigger analyze_context with correction
    // (tested in the routing test above)
  });
});
