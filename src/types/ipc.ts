// src/types/ipc.ts
import type { AnimationClip, PatchData } from "./animation";
import type { StyleProfile } from "./context";

// LLM event payloads
export interface LlmCompletePayload {
  clipId: string;
  result: AnimationResult;
}

export interface AnimationResult {
  requestId: string;
  schema: "ai-animator-clip-v1" | "ai-animator-patch-v1" | "ai-animator-style-v1";
  clip: AnimationClip;
  patch: PatchData | null;
  styleProfile: StyleProfile | null;
  isNewClip: boolean;
  isCorrection: boolean;
}

export interface LlmErrorPayload {
  clipId: string;
  error: string;
  retriesExhausted: boolean;
  attempt: number;
  maxAttempts: number;
}

export interface LlmRetryingPayload {
  clipId: string;
  attempt: number;
  maxAttempts: number;
  errorSummary: string;
}

export interface CliStatusPayload {
  backend: string;
  status: "connected" | "disconnected" | "error";
  message?: string;
}

export interface UndoBufferChangedPayload {
  clipId: string;
  undoDepth: number;
  redoDepth: number;
  latestDescription?: string;
}

export interface SnapshotChangedPayload {
  clipId: string;
  action: "create" | "delete" | "rename" | "reparent";
  snapshotId: string;
  snapshots: import("./version").SnapshotEntry[];
}
