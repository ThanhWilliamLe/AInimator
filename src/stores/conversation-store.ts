// src/stores/conversation-store.ts
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type {
  ConversationMessage,
  ResultCardMessage,
  ContextConfirmationMessage,
} from "@/types/conversation";

function nextId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

// Per-clip messages stored in a map; `activeClipId` selects which to display
interface ConversationState {
  activeClipId: string | null;
  messagesByClip: Record<string, ConversationMessage[]>;
  isGenerating: boolean;
  connectionStatus: "connected" | "disconnected" | "error";
  /** Queued prompts waiting to be processed sequentially */
  promptQueue: string[];
  setActiveClipId: (clipId: string | null) => void;
  addUserMessage: (content: string) => void;
  addAiResponse: (content: string) => void;
  addResultCard: (data: Omit<ResultCardMessage, "id" | "type" | "timestamp">) => void;
  addContextConfirmation: (
    data: Omit<ContextConfirmationMessage, "id" | "type" | "timestamp">,
  ) => void;
  addError: (content: string) => void;
  addSystemStatus: (content: string) => void;
  updateResultCardStatus: (messageId: string, status: ResultCardMessage["status"]) => void;
  updateContextConfirmationStatus: (
    messageId: string,
    status: ContextConfirmationMessage["status"],
  ) => void;
  setGenerating: (generating: boolean) => void;
  setConnectionStatus: (status: "connected" | "disconnected" | "error") => void;
  clearMessages: () => void;
  enqueuePrompt: (content: string) => void;
  dequeuePrompt: () => string | undefined;
  clearQueue: () => void;
}

function getMessages(s: ConversationState): ConversationMessage[] {
  return s.activeClipId ? (s.messagesByClip[s.activeClipId] ?? []) : [];
}

function appendMessage(s: ConversationState, msg: ConversationMessage): Partial<ConversationState> {
  if (!s.activeClipId) return {};
  const existing = s.messagesByClip[s.activeClipId] ?? [];
  return { messagesByClip: { ...s.messagesByClip, [s.activeClipId]: [...existing, msg] } };
}

export const useConversationStore = create<ConversationState>()(
  persist(
    (set, get) => ({
      activeClipId: null,
      messagesByClip: {},
      isGenerating: false,
      connectionStatus: "connected",
      promptQueue: [],
      setActiveClipId: (clipId) => set({ activeClipId: clipId }),
      addUserMessage: (content) =>
        set((s) =>
          appendMessage(s, {
            id: nextId(),
            type: "user-prompt",
            content,
            timestamp: new Date().toISOString(),
          }),
        ),
      addAiResponse: (content) =>
        set((s) =>
          appendMessage(s, {
            id: nextId(),
            type: "ai-response",
            content,
            timestamp: new Date().toISOString(),
          }),
        ),
      addResultCard: (data) =>
        set((s) =>
          appendMessage(s, {
            ...data,
            id: nextId(),
            type: "result-card",
            timestamp: new Date().toISOString(),
          }),
        ),
      addContextConfirmation: (data) =>
        set((s) =>
          appendMessage(s, {
            ...data,
            id: nextId(),
            type: "context-confirmation",
            timestamp: new Date().toISOString(),
          }),
        ),
      addError: (content) =>
        set((s) =>
          appendMessage(s, {
            id: nextId(),
            type: "error",
            content,
            timestamp: new Date().toISOString(),
          }),
        ),
      addSystemStatus: (content) =>
        set((s) =>
          appendMessage(s, {
            id: nextId(),
            type: "system-status",
            content,
            timestamp: new Date().toISOString(),
          }),
        ),
      updateResultCardStatus: (messageId, status) =>
        set((s) => {
          if (!s.activeClipId) return {};
          const msgs = s.messagesByClip[s.activeClipId] ?? [];
          return {
            messagesByClip: {
              ...s.messagesByClip,
              [s.activeClipId]: msgs.map((m) =>
                m.id === messageId && m.type === "result-card" ? { ...m, status } : m,
              ),
            },
          };
        }),
      updateContextConfirmationStatus: (messageId, status) =>
        set((s) => {
          if (!s.activeClipId) return {};
          const msgs = s.messagesByClip[s.activeClipId] ?? [];
          return {
            messagesByClip: {
              ...s.messagesByClip,
              [s.activeClipId]: msgs.map((m) =>
                m.id === messageId && m.type === "context-confirmation" ? { ...m, status } : m,
              ),
            },
          };
        }),
      setGenerating: (generating) => set({ isGenerating: generating }),
      setConnectionStatus: (status) => set({ connectionStatus: status }),
      clearMessages: () =>
        set((s) => {
          if (!s.activeClipId) return {};
          return { messagesByClip: { ...s.messagesByClip, [s.activeClipId]: [] } };
        }),
      enqueuePrompt: (content) => set((s) => ({ promptQueue: [...s.promptQueue, content] })),
      dequeuePrompt: () => {
        const queue = get().promptQueue;
        if (queue.length === 0) return undefined;
        const [next, ...rest] = queue;
        set({ promptQueue: rest });
        return next;
      },
      clearQueue: () => set({ promptQueue: [] }),
    }),
    {
      name: "ainimator-conversations",
      partialize: (state) => ({ messagesByClip: state.messagesByClip }),
    },
  ),
);

// Selector for current clip's messages (use in components)
export const selectMessages = (s: ConversationState): ConversationMessage[] => getMessages(s);

// DEV: Expose store for test bridge
if (import.meta.env.DEV) {
  (window as any).__zustandStores ??= {};
  (window as any).__zustandStores.conversation = useConversationStore;
}
