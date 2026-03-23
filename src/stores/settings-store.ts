// src/stores/settings-store.ts
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ProjectSettings } from "@/types/project";

interface SettingsState extends ProjectSettings {
  // API key (stored in memory only — never persisted to disk)
  apiKey: string;
  // CLI tool paths
  claudeCodePath: string;
  geminiCliPath: string;
  setActiveBackend: (backend: ProjectSettings["activeBackend"]) => void;
  setDefaultExportFormat: (format: ProjectSettings["defaultExportFormat"]) => void;
  setPreviewFps: (fps: number) => void;
  setPreviewLoop: (value: boolean) => void;
  setApiKey: (key: string) => void;
  setClaudeCodePath: (path: string) => void;
  setGeminiCliPath: (path: string) => void;
  loadSettings: (settings: ProjectSettings) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      activeBackend: "claude-api",
      defaultExportFormat: "anim",
      previewFps: 30,
      previewLoop: true,
      contextPersistence: "project",
      apiKey: "",
      claudeCodePath: "claude",
      geminiCliPath: "gemini",
      setActiveBackend: (backend) => set({ activeBackend: backend }),
      setDefaultExportFormat: (format) => set({ defaultExportFormat: format }),
      setPreviewFps: (fps) => set({ previewFps: fps }),
      setPreviewLoop: (value) => set({ previewLoop: value }),
      setApiKey: (key) => set({ apiKey: key }),
      setClaudeCodePath: (path) => set({ claudeCodePath: path }),
      setGeminiCliPath: (path) => set({ geminiCliPath: path }),
      loadSettings: (settings) => set(settings),
    }),
    {
      name: "ainimator-settings",
      partialize: (state) => ({
        activeBackend: state.activeBackend,
        claudeCodePath: state.claudeCodePath,
        geminiCliPath: state.geminiCliPath,
        defaultExportFormat: state.defaultExportFormat,
        previewFps: state.previewFps,
        previewLoop: state.previewLoop,
      }),
    },
  ),
);

// DEV: Expose store for test bridge
if (import.meta.env.DEV) {
  (window as any).__zustandStores ??= {};
  (window as any).__zustandStores.settings = useSettingsStore;
}

/** Check whether persisted settings already exist in localStorage (for skipping onboarding). */
export function hasPersistedSettings(): boolean {
  try {
    return localStorage.getItem("ainimator-settings") !== null;
  } catch {
    return false;
  }
}
