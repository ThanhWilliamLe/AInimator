// src/components/conversation/SessionHeader.tsx
import { Circle } from "lucide-react";
import { useConversationStore } from "@/stores/conversation-store";

interface SessionHeaderProps {
  onClearChat: () => void;
}

const statusColors: Record<string, string> = {
  connected: "text-accent",
  disconnected: "text-warning",
  error: "text-error",
};

const statusLabels: Record<string, string> = {
  connected: "Connected",
  disconnected: "Disconnected — next command will reconnect",
  error: "Error — check Settings tab",
};

export function SessionHeader({ onClearChat }: SessionHeaderProps) {
  const isGenerating = useConversationStore((s) => s.isGenerating);
  const connectionStatus = useConversationStore((s) => s.connectionStatus);
  const dotColor = isGenerating
    ? "text-warning"
    : (statusColors[connectionStatus] ?? "text-accent");

  const showReconnectHint = !isGenerating && connectionStatus !== "connected";

  return (
    <div className="flex items-center justify-between px-4 py-2 border-b border-border">
      <div className="flex items-center gap-2">
        <span title={isGenerating ? "Generating..." : statusLabels[connectionStatus]}>
          <Circle
            className={`w-2.5 h-2.5 fill-current ${dotColor}${isGenerating ? " animate-pulse-ring" : ""}`}
          />
        </span>
        <span className="text-sm text-text-secondary">
          {isGenerating ? "Generating..." : "Chat"}
        </span>
        {showReconnectHint && (
          <span className="text-xs text-warning">
            {connectionStatus === "error" ? "Check settings" : "Will reconnect on next command"}
          </span>
        )}
      </div>
      <button
        onClick={onClearChat}
        className="text-xs text-text-muted hover:text-text-primary transition-colors"
        title="Clears conversation history — your animations and clips are kept."
      >
        Clear History
      </button>
    </div>
  );
}
