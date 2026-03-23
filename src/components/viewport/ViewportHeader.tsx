import { useCallback } from "react";
import { RotateCcw } from "lucide-react";
import { useUIStore, type ViewportMode, type CompareLayout } from "@/stores/ui-store";

const modes: { id: ViewportMode; label: string }[] = [
  { id: "preview", label: "Preview" },
  { id: "compare", label: "Compare" },
];

const compareLayouts: { id: CompareLayout; label: string }[] = [
  { id: "side-by-side", label: "Side-by-side" },
  { id: "overlay", label: "Overlay" },
];

export function ViewportHeader() {
  const viewportMode = useUIStore((s) => s.viewportMode);
  const setViewportMode = useUIStore((s) => s.setViewportMode);
  const compareLayout = useUIStore((s) => s.compareLayout);
  const setCompareLayout = useUIStore((s) => s.setCompareLayout);

  const handleResetCamera = useCallback(() => {
    window.dispatchEvent(new CustomEvent("app:reset-camera"));
  }, []);

  return (
    <div className="flex items-center justify-between px-3 py-2 bg-bg-surface border-b border-border">
      <div className="flex gap-1 items-center">
        {modes.map(({ id, label }) => (
          <button
            key={id}
            role="tab"
            aria-selected={viewportMode === id}
            aria-label={label}
            className={`px-3 py-1 text-xs transition-colors relative ${
              viewportMode === id
                ? "text-text-primary"
                : "text-text-secondary hover:text-text-primary"
            }`}
            style={
              viewportMode === id
                ? { boxShadow: "inset 0 -2px 0 0 var(--color-accent, #3b82f6)" }
                : undefined
            }
            onClick={() => setViewportMode(id)}
          >
            {label}
          </button>
        ))}
        {/* Compare layout toggle -- only visible in compare mode */}
        {viewportMode === "compare" && (
          <div className="flex gap-0.5 ml-3 bg-bg-deep rounded px-0.5 py-0.5">
            {compareLayouts.map(({ id, label }) => (
              <button
                key={id}
                aria-label={label}
                className={`px-2 py-0.5 text-xs rounded transition-colors ${
                  compareLayout === id
                    ? "bg-bg-raised text-text-primary"
                    : "text-text-secondary hover:text-text-primary"
                }`}
                onClick={() => setCompareLayout(id)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <button
        aria-label="Reset camera"
        className="p-1 text-text-secondary hover:text-text-primary rounded transition-colors"
        onClick={handleResetCamera}
      >
        <RotateCcw className="w-4 h-4" />
      </button>
    </div>
  );
}
