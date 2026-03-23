// src/components/sidebar/SettingsTab.tsx
import { useCallback, useState } from "react";
import { useSettingsStore } from "@/stores/settings-store";
import { invoke } from "@/lib/ipc/invoke";
import type { ProjectSettings } from "@/types/project";

function saveSettings() {
  const state = useSettingsStore.getState();
  const settings: ProjectSettings = {
    activeBackend: state.activeBackend,
    defaultExportFormat: state.defaultExportFormat,
    previewFps: state.previewFps,
    previewLoop: state.previewLoop,
    contextPersistence: state.contextPersistence,
  };
  invoke("save_project_settings", { settings }).catch(() => {
    // save failed — non-critical, settings are in memory
  });
}

export function SettingsTab() {
  const backend = useSettingsStore((s) => s.activeBackend);
  const setBackend = useSettingsStore((s) => s.setActiveBackend);
  const previewLoop = useSettingsStore((s) => s.previewLoop);
  const setPreviewLoop = useSettingsStore((s) => s.setPreviewLoop);
  const apiKey = useSettingsStore((s) => s.apiKey);
  const setApiKey = useSettingsStore((s) => s.setApiKey);
  const claudeCodePath = useSettingsStore((s) => s.claudeCodePath);
  const setClaudeCodePath = useSettingsStore((s) => s.setClaudeCodePath);
  const geminiCliPath = useSettingsStore((s) => s.geminiCliPath);
  const setGeminiCliPath = useSettingsStore((s) => s.setGeminiCliPath);
  const [showApiKey, setShowApiKey] = useState(false);

  const handleBackendChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      setBackend(e.target.value as typeof backend);
      saveSettings();
    },
    [setBackend],
  );

  const handleLoopChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setPreviewLoop(e.target.checked);
      saveSettings();
    },
    [setPreviewLoop],
  );

  return (
    <div className="space-y-4">
      <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
        LLM Backend
      </h3>
      <select
        value={backend}
        onChange={handleBackendChange}
        className="w-full bg-bg-raised text-text-primary text-sm rounded-md px-2 py-1.5 border border-border-active"
      >
        <option value="claude-api">Claude API</option>
        <option value="claude-code-cli">Claude Code CLI</option>
        <option value="gemini-cli">Gemini CLI</option>
      </select>

      {backend === "claude-api" && (
        <>
          <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
            API Key
          </h3>
          <div className="flex gap-1">
            <input
              type={showApiKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              onBlur={() => {
                if (apiKey) {
                  invoke("set_api_key", { apiKey }).catch(() => {
                    // non-critical — engine will use empty key until next attempt
                  });
                }
              }}
              placeholder="sk-ant-..."
              className="flex-1 bg-bg-raised text-text-primary text-sm rounded-md px-2 py-1.5 border border-border-active placeholder:text-text-muted"
            />
            <button
              onClick={() => setShowApiKey(!showApiKey)}
              className="px-2 text-xs text-text-secondary hover:text-text-primary"
            >
              {showApiKey ? "Hide" : "Show"}
            </button>
          </div>
          <p className="text-xs text-text-muted">Stored in memory only — never saved to disk</p>
        </>
      )}

      {backend === "claude-code-cli" && (
        <>
          <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
            Claude Code Path
          </h3>
          <input
            type="text"
            value={claudeCodePath}
            onChange={(e) => setClaudeCodePath(e.target.value)}
            onBlur={saveSettings}
            className="w-full bg-bg-raised text-text-primary text-sm rounded-md px-2 py-1.5 border border-border-active"
          />
        </>
      )}

      {backend === "gemini-cli" && (
        <>
          <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
            Gemini CLI Path
          </h3>
          <input
            type="text"
            value={geminiCliPath}
            onChange={(e) => setGeminiCliPath(e.target.value)}
            onBlur={saveSettings}
            className="w-full bg-bg-raised text-text-primary text-sm rounded-md px-2 py-1.5 border border-border-active"
          />
        </>
      )}

      <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
        Export Format
      </h3>
      <select
        disabled
        value="anim"
        className="w-full bg-bg-raised text-text-primary text-sm rounded-md px-2 py-1.5 border border-border-active disabled:opacity-60"
      >
        <option value="anim">.anim (Unity)</option>
      </select>
      <p className="text-xs text-text-muted">Only .anim (Unity) supported in v1.0</p>

      <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
        Preview
      </h3>
      <label className="flex items-center gap-2 text-sm text-text-primary">
        <input
          type="checkbox"
          checked={previewLoop}
          onChange={handleLoopChange}
          className="rounded"
        />
        Loop by default
      </label>
    </div>
  );
}
