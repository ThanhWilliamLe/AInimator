// src/types/project.ts
import type { AnimationClip } from "./animation";
import type { Skeleton } from "./skeleton";
import type { StyleProfile, ContextReferences } from "./context";

export interface ProjectSettings {
  activeBackend: "claude-api" | "claude-code-cli" | "gemini-cli";
  defaultExportFormat: "anim";
  previewFps: number;
  previewLoop: boolean;
  contextPersistence: "project" | "session";
}

export interface ProjectUI {
  sidebarExpanded: boolean;
  panelSplitRatio: number;
}

export interface ProjectState {
  name: string;
  path: string;
  createdAt: string;
  settings: ProjectSettings;
  ui: ProjectUI;
  skeleton: Skeleton | null;
  clips: AnimationClip[];
  context: {
    styleProfile: StyleProfile | null;
    references: ContextReferences;
  };
}
