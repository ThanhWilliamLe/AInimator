// src/types/conversation.ts
export type MessageType =
  | "user-prompt"
  | "ai-response"
  | "result-card"
  | "context-confirmation"
  | "error"
  | "system-status";

export interface BaseMessage {
  id: string;
  type: MessageType;
  timestamp: string;
}

export interface UserPromptMessage extends BaseMessage {
  type: "user-prompt";
  content: string;
}

export interface AiResponseMessage extends BaseMessage {
  type: "ai-response";
  content: string;
}

export interface ResultCardMessage extends BaseMessage {
  type: "result-card";
  clipId: string;
  clipName: string;
  duration: number;
  frameCount: number;
  description: string;
  status: "pending" | "accepted" | "rejected" | "undone";
}

export interface ContextConfirmationMessage extends BaseMessage {
  type: "context-confirmation";
  summary: string;
  tags: string[];
  status: "pending" | "confirmed" | "correcting";
}

export interface ErrorMessage extends BaseMessage {
  type: "error";
  content: string;
  retriesExhausted?: boolean;
  attempt?: number;
  maxAttempts?: number;
}

export interface SystemStatusMessage extends BaseMessage {
  type: "system-status";
  content: string;
}

export type ConversationMessage =
  | UserPromptMessage
  | AiResponseMessage
  | ResultCardMessage
  | ContextConfirmationMessage
  | ErrorMessage
  | SystemStatusMessage;
