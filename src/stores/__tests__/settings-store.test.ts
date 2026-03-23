// src/stores/__tests__/settings-store.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { useSettingsStore } from "../settings-store";

describe("SettingsStore", () => {
  beforeEach(() => {
    useSettingsStore.setState(useSettingsStore.getInitialState());
  });

  it("starts with claude-api backend", () => {
    expect(useSettingsStore.getState().activeBackend).toBe("claude-api");
  });

  it("changes backend", () => {
    useSettingsStore.getState().setActiveBackend("gemini-cli");
    expect(useSettingsStore.getState().activeBackend).toBe("gemini-cli");
  });

  it("changes export format", () => {
    expect(useSettingsStore.getState().defaultExportFormat).toBe("anim");
  });

  it("changes preview fps", () => {
    useSettingsStore.getState().setPreviewFps(60);
    expect(useSettingsStore.getState().previewFps).toBe(60);
  });

  it("changes preview loop", () => {
    useSettingsStore.getState().setPreviewLoop(false);
    expect(useSettingsStore.getState().previewLoop).toBe(false);
  });

  it("loads settings", () => {
    useSettingsStore.getState().loadSettings({
      activeBackend: "gemini-cli",
      defaultExportFormat: "anim",
      previewFps: 24,
      previewLoop: false,
      contextPersistence: "session",
    });
    expect(useSettingsStore.getState().activeBackend).toBe("gemini-cli");
    expect(useSettingsStore.getState().previewFps).toBe(24);
    expect(useSettingsStore.getState().contextPersistence).toBe("session");
  });
});
