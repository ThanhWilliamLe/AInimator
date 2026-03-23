// src/components/conversation/ResultCard.tsx
import { Check, Shuffle, GitCompare, X, Eye } from "lucide-react";

interface ResultCardProps {
  clipName: string;
  duration: number;
  frameCount: number;
  description: string;
  changesSummary?: string;
  status: "pending" | "accepted" | "rejected" | "undone";
  onAccept: () => void;
  onVary: () => void;
  onCompare: () => void;
  onReject: () => void;
}

export function ResultCard({
  clipName,
  duration,
  frameCount,
  description,
  changesSummary,
  status,
  onAccept,
  onVary,
  onCompare,
  onReject,
}: ResultCardProps) {
  const dimmed = status === "undone" || status === "rejected";
  const showActions = status === "pending";

  return (
    <div
      data-testid="result-card"
      className={`rounded-lg border border-border-active bg-bg-raised p-4 space-y-3 animate-slide-in-left ${dimmed ? "opacity-50" : ""}`}
      style={{ boxShadow: "var(--shadow-md)" }}
    >
      <div className="flex items-center gap-2">
        <Check className="w-4 h-4 text-accent" />
        <span className="font-medium text-sm text-text-primary">{clipName}</span>
        <span className="text-xs text-text-muted ml-auto bg-bg-deep px-2 py-0.5 rounded-full">
          {duration.toFixed(1)}s {frameCount}f
        </span>
      </div>
      <p className="text-sm text-text-secondary">{description}</p>
      {changesSummary && <p className="text-xs text-text-muted italic">{changesSummary}</p>}
      {status === "accepted" && (
        <p className="flex items-center gap-1 text-xs text-emerald-500/80">
          <Check className="w-3 h-3" /> Accepted — saved to project
        </p>
      )}
      {showActions && (
        <p className="flex items-center gap-1 text-xs text-accent/70">
          <Eye className="w-3 h-3" /> Preview playing in viewport
        </p>
      )}
      {showActions && (
        <div className="flex gap-2">
          <button
            onClick={onAccept}
            title="Accept (Ctrl+Enter)"
            className="flex items-center gap-1 px-2.5 py-1 text-xs bg-accent-strong text-white hover:bg-accent-mid rounded-md transition-colors"
            style={{ boxShadow: "var(--shadow-sm)" }}
          >
            <Check className="w-3 h-3" /> Accept
          </button>
          <button
            onClick={onVary}
            className="flex items-center gap-1 px-2.5 py-1 text-xs bg-bg-hover text-text-secondary hover:bg-bg-surface rounded-md transition-colors"
          >
            <Shuffle className="w-3 h-3" /> Vary
          </button>
          <button
            onClick={onCompare}
            className="flex items-center gap-1 px-2.5 py-1 text-xs bg-bg-hover text-text-secondary hover:bg-bg-surface rounded-md transition-colors"
          >
            <GitCompare className="w-3 h-3" /> Compare
          </button>
          <button
            onClick={onReject}
            title="Reject (Esc)"
            className="flex items-center gap-1 px-2.5 py-1 text-xs bg-error/10 text-error hover:bg-error/20 rounded-md transition-colors"
          >
            <X className="w-3 h-3" /> Reject
          </button>
        </div>
      )}
    </div>
  );
}
