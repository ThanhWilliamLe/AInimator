import { Repeat } from "lucide-react";
import { useAnimationStore } from "@/stores/animation-store";

const speeds = [0.25, 0.5, 1, 2];

export function TimelineInfo() {
  const currentFrame = useAnimationStore((s) => s.currentFrame);
  const totalFrames = useAnimationStore((s) => s.totalFrames);
  const fps = useAnimationStore((s) => s.fps);
  const loop = useAnimationStore((s) => s.loop);
  const speed = useAnimationStore((s) => s.speed);
  const toggleLoop = useAnimationStore((s) => s.toggleLoop);
  const setSpeed = useAnimationStore((s) => s.setSpeed);

  const currentTime = fps > 0 ? (currentFrame / fps).toFixed(2) : "0.00";
  const totalTime = fps > 0 ? (totalFrames / fps).toFixed(2) : "0.00";

  return (
    <div className="flex items-center gap-3 text-xs text-text-muted">
      <span className="font-mono text-text-muted bg-bg-deep rounded-sm px-1.5">
        {currentFrame}/{totalFrames}
      </span>
      <span className="font-mono">{fps} fps</span>
      <span className="font-mono">
        {currentTime}s / {totalTime}s
      </span>
      <button
        onClick={toggleLoop}
        className={`p-1 rounded transition-colors ${loop ? "text-accent" : "text-text-muted"}`}
        aria-label="Toggle loop"
      >
        <Repeat className="w-3.5 h-3.5" />
      </button>
      <select
        value={speed}
        onChange={(e) => setSpeed(Number(e.target.value))}
        className="bg-bg-raised text-text-secondary text-xs rounded px-1 py-0.5 border-none"
        aria-label="Playback speed"
      >
        {speeds.map((s) => (
          <option key={s} value={s}>
            {s}x
          </option>
        ))}
      </select>
    </div>
  );
}
