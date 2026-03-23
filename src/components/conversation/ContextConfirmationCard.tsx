// src/components/conversation/ContextConfirmationCard.tsx
interface ContextConfirmationCardProps {
  summary: string;
  tags: string[];
  status: "pending" | "confirmed" | "correcting";
  onConfirm: () => void;
  onCorrect: () => void;
}

export function ContextConfirmationCard({
  summary,
  tags,
  status,
  onConfirm,
  onCorrect,
}: ContextConfirmationCardProps) {
  return (
    <div
      className="rounded-lg border border-border-active bg-bg-raised p-4 space-y-3 animate-slide-in-left"
      style={{ boxShadow: "var(--shadow-md)" }}
    >
      <h4 className="text-sm font-medium text-text-primary">
        {status === "confirmed" ? "Style Profile Confirmed" : "Style Profile Updated"}
      </h4>
      <div className="flex flex-wrap gap-1">
        {tags.map((tag) => (
          <span
            key={tag}
            className="text-xs px-2 py-0.5 bg-bg-hover text-text-primary rounded-full"
          >
            {tag}
          </span>
        ))}
      </div>
      <p className="text-sm text-text-secondary italic">&ldquo;{summary}&rdquo;</p>
      {status === "pending" && (
        <div className="flex gap-2">
          <button
            onClick={onConfirm}
            className="px-3 py-1 text-xs bg-green-900/30 text-green-400 hover:bg-green-900/50 rounded-md transition-colors"
          >
            Confirm
          </button>
          <button
            onClick={onCorrect}
            className="px-3 py-1 text-xs bg-bg-hover text-text-primary hover:bg-border-active rounded-md transition-colors"
          >
            Correct...
          </button>
        </div>
      )}
      {status === "confirmed" && <p className="text-xs text-green-500">Saved to project</p>}
      {status === "correcting" && (
        <p className="text-xs text-warning">Type your correction below, then send</p>
      )}
    </div>
  );
}
