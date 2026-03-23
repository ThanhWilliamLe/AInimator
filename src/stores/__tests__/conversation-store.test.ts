// src/stores/__tests__/conversation-store.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { useConversationStore, selectMessages } from "../conversation-store";

const CLIP_ID = "c_test1";

describe("ConversationStore", () => {
  beforeEach(() => {
    useConversationStore.setState(useConversationStore.getInitialState());
  });

  it("starts with no messages", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    expect(selectMessages(useConversationStore.getState())).toEqual([]);
  });

  it("adds a user message to active clip", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useConversationStore.getState().addUserMessage("test prompt");
    const msgs = selectMessages(useConversationStore.getState());
    expect(msgs).toHaveLength(1);
    expect(msgs[0].type).toBe("user-prompt");
  });

  it("adds a system status message", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useConversationStore.getState().addSystemStatus("Generating...");
    const msgs = selectMessages(useConversationStore.getState());
    expect(msgs).toHaveLength(1);
    expect(msgs[0].type).toBe("system-status");
  });

  it("clears messages for active clip only", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useConversationStore.getState().addUserMessage("test");
    useConversationStore.getState().setActiveClipId("c_other");
    useConversationStore.getState().addUserMessage("other");
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useConversationStore.getState().clearMessages();
    expect(selectMessages(useConversationStore.getState())).toEqual([]);
    // Other clip's messages untouched
    useConversationStore.getState().setActiveClipId("c_other");
    expect(selectMessages(useConversationStore.getState())).toHaveLength(1);
  });

  it("tracks generating state", () => {
    useConversationStore.getState().setGenerating(true);
    expect(useConversationStore.getState().isGenerating).toBe(true);
  });

  it("isolates messages between clips", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useConversationStore.getState().addUserMessage("clip1 msg");
    useConversationStore.getState().setActiveClipId("c_other");
    useConversationStore.getState().addUserMessage("clip2 msg");
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    const msgs = selectMessages(useConversationStore.getState());
    expect(msgs).toHaveLength(1);
    expect((msgs[0] as { content: string }).content).toBe("clip1 msg");
  });

  it("tracks connection status", () => {
    useConversationStore.getState().setConnectionStatus("disconnected");
    expect(useConversationStore.getState().connectionStatus).toBe("disconnected");
  });

  it("adds AI response message", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useConversationStore.getState().addAiResponse("Generated walk cycle");
    const msgs = selectMessages(useConversationStore.getState());
    expect(msgs).toHaveLength(1);
    expect(msgs[0].type).toBe("ai-response");
  });

  it("adds result card", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useConversationStore.getState().addResultCard({
      clipId: "c_r1",
      clipName: "walk",
      duration: 1.0,
      frameCount: 30,
      description: "Walk cycle",
      status: "pending",
    });
    const msgs = selectMessages(useConversationStore.getState());
    expect(msgs).toHaveLength(1);
    expect(msgs[0].type).toBe("result-card");
  });

  it("adds context confirmation", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useConversationStore.getState().addContextConfirmation({
      summary: "Snappy timing",
      tags: ["snappy"],
      status: "pending",
    });
    const msgs = selectMessages(useConversationStore.getState());
    expect(msgs).toHaveLength(1);
    expect(msgs[0].type).toBe("context-confirmation");
  });

  it("adds error message", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useConversationStore.getState().addError("LLM timeout");
    const msgs = selectMessages(useConversationStore.getState());
    expect(msgs).toHaveLength(1);
    expect(msgs[0].type).toBe("error");
  });

  it("updates result card status", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useConversationStore.getState().addResultCard({
      clipId: "c_r1",
      clipName: "walk",
      duration: 1.0,
      frameCount: 30,
      description: "Walk cycle",
      status: "pending",
    });
    const msgId = selectMessages(useConversationStore.getState())[0].id;
    useConversationStore.getState().updateResultCardStatus(msgId, "accepted");
    const updated = selectMessages(useConversationStore.getState())[0];
    expect(updated.type === "result-card" && updated.status).toBe("accepted");
  });

  it("does nothing when adding message with no active clip", () => {
    useConversationStore.getState().addUserMessage("orphan");
    expect(useConversationStore.getState().messagesByClip).toEqual({});
  });

  it("updateContextConfirmationStatus updates to confirmed", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useConversationStore.getState().addContextConfirmation({
      summary: "Snappy timing",
      tags: ["snappy"],
      status: "pending",
    });
    const msgId = selectMessages(useConversationStore.getState())[0].id;
    useConversationStore.getState().updateContextConfirmationStatus(msgId, "confirmed");
    const updated = selectMessages(useConversationStore.getState())[0];
    expect(updated.type === "context-confirmation" && updated.status).toBe("confirmed");
  });

  it("updateContextConfirmationStatus updates to correcting", () => {
    useConversationStore.getState().setActiveClipId(CLIP_ID);
    useConversationStore.getState().addContextConfirmation({
      summary: "Floaty arcs",
      tags: ["floaty"],
      status: "pending",
    });
    const msgId = selectMessages(useConversationStore.getState())[0].id;
    useConversationStore.getState().updateContextConfirmationStatus(msgId, "correcting");
    const updated = selectMessages(useConversationStore.getState())[0];
    expect(updated.type === "context-confirmation" && updated.status).toBe("correcting");
  });
});
