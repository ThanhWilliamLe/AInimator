import { useCallback, useRef } from "react";

interface ResizablePanelProps {
  left: React.ReactNode;
  right: React.ReactNode;
  ratio: number;
  onRatioChange: (ratio: number) => void;
  minRatio?: number;
  maxRatio?: number;
}

export function ResizablePanel({
  left,
  right,
  ratio,
  onRatioChange,
  minRatio = 0.2,
  maxRatio = 0.8,
}: ResizablePanelProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const container = containerRef.current;
      if (!container) return;

      const onMouseMove = (moveEvent: MouseEvent) => {
        const rect = container.getBoundingClientRect();
        const newRatio = Math.min(
          maxRatio,
          Math.max(minRatio, (moveEvent.clientX - rect.left) / rect.width),
        );
        onRatioChange(newRatio);
      };

      const onMouseUp = () => {
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
      };

      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [onRatioChange, minRatio, maxRatio],
  );

  return (
    <div ref={containerRef} className="flex h-full w-full overflow-hidden">
      <div
        style={{ width: `${ratio * 100}%` }}
        className="h-full overflow-hidden"
      >
        {left}
      </div>
      <div
        className="w-1.5 bg-bg-raised hover:bg-border-active cursor-col-resize flex-shrink-0 transition-colors"
        onMouseDown={handleMouseDown}
        role="separator"
        aria-label="Resize panels"
      />
      <div
        style={{ width: `${(1 - ratio) * 100}%` }}
        className="h-full overflow-hidden"
      >
        {right}
      </div>
    </div>
  );
}
