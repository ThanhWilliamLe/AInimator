// src/lib/ipc/__tests__/use-ipc-events.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { emitMockEvent, listen, clearMockListeners } from "../events";
import { useProjectStore } from "@/stores/project-store";
import { useConversationStore } from "@/stores/conversation-store";
import { useContextStore } from "@/stores/context-store";
import { useVersionStore } from "@/stores/version-store";
import { useAnimationStore } from "@/stores/animation-store";
import { clipWalk } from "@/test/fixtures/clip-walk";
import type {
  LlmCompletePayload,
  LlmErrorPayload,
  LlmRetryingPayload,
  UndoBufferChangedPayload,
  SnapshotChangedPayload,
} from "@/types/ipc";

describe("IPC Event Handlers (via mock emit)", () => {
  beforeEach(() => {
    clearMockListeners();
    useProjectStore.setState(useProjectStore.getInitialState());
    useConversationStore.setState(useConversationStore.getInitialState());
    useContextStore.setState(useContextStore.getInitialState());
    useVersionStore.setState(useVersionStore.getInitialState());
    useAnimationStore.setState(useAnimationStore.getInitialState());
  });

  describe("version:undo-buffer-changed", () => {
    it("emits undo buffer change events", () => {
      const payload: UndoBufferChangedPayload = {
        clipId: "c_test1",
        undoDepth: 3,
        redoDepth: 1,
        latestDescription: "test",
      };
      // Verify no error on emit
      emitMockEvent("version:undo-buffer-changed", payload);
    });
  });

  describe("version:snapshot-changed", () => {
    it("emits snapshot change events", () => {
      const payload: SnapshotChangedPayload = {
        clipId: "c_test1",
        action: "create",
        snapshotId: "n_test1",
        snapshots: [
          {
            snapshotId: "n_test1",
            name: "test snap",
            parentSnapshotId: null,
            createdAt: "2026-03-22T00:00:00Z",
          },
        ],
      };
      emitMockEvent("version:snapshot-changed", payload);
    });
  });
});

describe("Mock Event Emission", () => {
  beforeEach(() => {
    clearMockListeners();
  });

  it("llm:complete event fires listeners", async () => {
    let received = false;
    await listen("llm:complete", () => {
      received = true;
    });

    const payload: LlmCompletePayload = {
      clipId: "c_test1",
      result: {
        requestId: "r_test1",
        schema: "ai-animator-clip-v1",
        clip: clipWalk,
        patch: null,
        styleProfile: null,
        isNewClip: true,
        isCorrection: false,
      },
    };
    emitMockEvent("llm:complete", payload);
    expect(received).toBe(true);
  });

  it("llm:error event fires listeners", async () => {
    let received = false;
    await listen("llm:error", () => {
      received = true;
    });

    const payload: LlmErrorPayload = {
      clipId: "c_test1",
      error: "Backend timeout",
      retriesExhausted: true,
      attempt: 3,
      maxAttempts: 3,
    };
    emitMockEvent("llm:error", payload);
    expect(received).toBe(true);
  });

  it("llm:retrying event fires listeners", async () => {
    let received = false;
    await listen("llm:retrying", () => {
      received = true;
    });

    const payload: LlmRetryingPayload = {
      clipId: "c_test1",
      attempt: 2,
      maxAttempts: 3,
      errorSummary: "Validation failed",
    };
    emitMockEvent("llm:retrying", payload);
    expect(received).toBe(true);
  });

  it("cli:status-changed event fires listeners", async () => {
    let receivedStatus = "";
    await listen("cli:status-changed", (payload) => {
      receivedStatus = payload.status;
    });

    emitMockEvent("cli:status-changed", {
      backend: "claude-code-cli",
      status: "disconnected",
    });
    expect(receivedStatus).toBe("disconnected");
  });

  it("multiple listeners for same event all fire", async () => {
    let count = 0;
    await listen("llm:complete", () => { count++; });
    await listen("llm:complete", () => { count++; });

    emitMockEvent("llm:complete", {
      clipId: "c_test1",
      result: {
        requestId: "r_1",
        schema: "ai-animator-clip-v1",
        clip: clipWalk,
        patch: null,
        styleProfile: null,
        isNewClip: true,
        isCorrection: false,
      },
    });
    expect(count).toBe(2);
  });

  it("unlisten removes the listener", async () => {
    let count = 0;
    const unlisten = await listen("llm:complete", () => { count++; });

    emitMockEvent("llm:complete", {
      clipId: "c_test1",
      result: { requestId: "r_1", schema: "ai-animator-clip-v1", clip: clipWalk, patch: null, styleProfile: null, isNewClip: true, isCorrection: false },
    });
    expect(count).toBe(1);

    unlisten();
    emitMockEvent("llm:complete", {
      clipId: "c_test1",
      result: { requestId: "r_2", schema: "ai-animator-clip-v1", clip: clipWalk, patch: null, styleProfile: null, isNewClip: true, isCorrection: false },
    });
    expect(count).toBe(1); // not incremented
  });
});
