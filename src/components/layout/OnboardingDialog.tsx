// src/components/layout/OnboardingDialog.tsx
import { useState } from "react";
import { Terminal, Cloud, Sparkles, ChevronRight, Check } from "lucide-react";
import { useSettingsStore } from "@/stores/settings-store";

interface OnboardingDialogProps {
  onComplete: () => void;
}

type Backend = "claude-code-cli" | "claude-api" | "gemini-cli";

const backends: {
  id: Backend;
  label: string;
  icon: typeof Terminal;
  description: string;
  configLabel: string;
  configPlaceholder: string;
}[] = [
  {
    id: "claude-code-cli",
    label: "Claude Code CLI",
    icon: Terminal,
    description: "Local CLI — no API key needed. Requires Claude Code installed.",
    configLabel: "CLI path",
    configPlaceholder: "claude",
  },
  {
    id: "claude-api",
    label: "Claude API",
    icon: Cloud,
    description: "Cloud API — requires an Anthropic API key.",
    configLabel: "API key",
    configPlaceholder: "sk-ant-...",
  },
  {
    id: "gemini-cli",
    label: "Gemini CLI",
    icon: Sparkles,
    description: "Local CLI — requires Gemini CLI installed.",
    configLabel: "CLI path",
    configPlaceholder: "gemini",
  },
];

export function OnboardingDialog({ onComplete }: OnboardingDialogProps) {
  const [step, setStep] = useState<"choose" | "configure">("choose");
  const [selected, setSelected] = useState<Backend>("claude-code-cli");
  const [configValue, setConfigValue] = useState("");

  const setActiveBackend = useSettingsStore((s) => s.setActiveBackend);
  const setApiKey = useSettingsStore((s) => s.setApiKey);
  const setClaudeCodePath = useSettingsStore((s) => s.setClaudeCodePath);
  const setGeminiCliPath = useSettingsStore((s) => s.setGeminiCliPath);

  const selectedBackend = backends.find((b) => b.id === selected)!;

  const handleContinue = () => {
    if (step === "choose") {
      // Pre-fill default config value
      if (selected === "claude-code-cli") setConfigValue("claude");
      else if (selected === "gemini-cli") setConfigValue("gemini");
      else setConfigValue("");
      setStep("configure");
      return;
    }

    // Apply settings
    setActiveBackend(selected);
    if (selected === "claude-api") {
      setApiKey(configValue);
    } else if (selected === "claude-code-cli") {
      setClaudeCodePath(configValue || "claude");
    } else {
      setGeminiCliPath(configValue || "gemini");
    }

    onComplete();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: "rgba(6,9,17,0.8)", backdropFilter: "blur(4px)" }}
    >
      <div
        className="w-full max-w-md bg-bg-surface text-text-primary p-6 space-y-5"
        style={{
          borderRadius: "var(--radius-xl)",
          boxShadow: "var(--shadow-lg)",
          border: "1px solid rgba(255,255,255,0.06)",
        }}
      >
        {/* Header */}
        <div className="text-center">
          <h2 className="text-xl font-semibold">
            Welcome to <span className="text-accent">AInimator</span>
          </h2>
          <p className="text-sm text-text-muted mt-1">
            {step === "choose"
              ? "Generate Unity animation clips from text prompts"
              : `Configure ${selectedBackend.label}`}
          </p>
          {step === "choose" && (
            <p className="text-xs text-text-muted mt-2">
              Import a rigged model, describe the motion you want, and get .anim files ready for
              Unity.
            </p>
          )}
        </div>

        {step === "choose" ? (
          /* Backend selection cards */
          <div className="space-y-2">
            {backends.map((b) => {
              const Icon = b.icon;
              const isSelected = selected === b.id;
              return (
                <button
                  key={b.id}
                  onClick={() => setSelected(b.id)}
                  className={`w-full flex items-center gap-3 p-3 rounded-lg text-left transition-colors ${
                    isSelected
                      ? "bg-accent-dim text-text-primary"
                      : "bg-bg-raised text-text-secondary hover:bg-bg-hover"
                  }`}
                  style={{
                    border: isSelected
                      ? "1px solid rgba(92,224,184,0.2)"
                      : "1px solid rgba(255,255,255,0.04)",
                    boxShadow: isSelected ? "var(--shadow-sm)" : "none",
                  }}
                >
                  <div
                    className={`w-8 h-8 rounded-md flex items-center justify-center ${
                      isSelected ? "bg-accent-mid text-accent" : "bg-bg-deep text-text-muted"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium">{b.label}</div>
                    <div className="text-xs text-text-muted">{b.description}</div>
                  </div>
                  {isSelected && <Check className="w-4 h-4 text-accent flex-shrink-0" />}
                </button>
              );
            })}
          </div>
        ) : (
          /* Configuration step */
          <div className="space-y-3">
            <label className="block">
              <span className="text-sm text-text-secondary">{selectedBackend.configLabel}</span>
              <input
                type={selected === "claude-api" ? "password" : "text"}
                value={configValue}
                onChange={(e) => setConfigValue(e.target.value)}
                placeholder={selectedBackend.configPlaceholder}
                className="mt-1 w-full bg-bg-raised text-text-primary text-sm px-3 py-2 rounded-md border border-border focus:border-accent/30 outline-none font-mono"
                style={{ boxShadow: "var(--shadow-inset)" }}
                autoFocus
              />
            </label>
            <p className="text-xs text-text-muted">
              {selected === "claude-api"
                ? "Your API key is stored in memory only — never written to disk."
                : "Leave as default if the CLI is in your system PATH."}
            </p>
          </div>
        )}

        {/* Actions */}
        <div className="flex justify-between items-center pt-1">
          {step === "configure" ? (
            <button
              onClick={() => setStep("choose")}
              className="text-sm text-text-muted hover:text-text-secondary transition-colors"
            >
              Back
            </button>
          ) : (
            <div />
          )}
          <button
            onClick={handleContinue}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white rounded-md"
            style={{
              background: "var(--accent-strong)",
              boxShadow: "var(--shadow-sm)",
              borderRadius: "var(--radius-md)",
            }}
          >
            {step === "choose" ? (
              <>
                Continue <ChevronRight className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" /> Done
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
