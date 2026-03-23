// src/types/context.ts
export interface StyleProfile {
  version: number;
  summary: string;
  tags: string[];
  metrics: Record<string, string>;
  referenceClips: string[];
  analyzedAt: string;
}

export interface ContextReferences {
  clips: string[];
  updatedAt: string;
}
