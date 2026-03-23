import { useProjectStore } from "@/stores/project-store";
import { useSettingsStore } from "@/stores/settings-store";

const backendLabels: Record<string, string> = {
  "claude-api": "Claude API",
  "claude-code-cli": "Claude Code CLI",
  "gemini-cli": "Gemini CLI",
};

export function TitleBar() {
  const projectName = useProjectStore((s) => s.projectName);
  const backend = useSettingsStore((s) => s.activeBackend);

  return (
    <div
      className="flex items-center justify-between h-10 px-4 bg-bg-raised text-text-primary border-b border-border select-none"
      style={{ boxShadow: "var(--shadow-sm)" }}
      data-tauri-drag-region
    >
      <div className="flex items-center gap-3">
        <span className="font-semibold text-sm text-accent">AInimator</span>
        {projectName && (
          <>
            <span className="text-text-muted">/</span>
            <span className="text-sm text-text-secondary">{projectName}</span>
          </>
        )}
      </div>
      <span className="text-xs px-2 py-0.5 bg-accent-dim text-accent border border-border rounded font-mono">
        {backendLabels[backend] ?? backend}
      </span>
    </div>
  );
}
