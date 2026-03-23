import { SkipBack, ChevronLeft, Play, Pause, ChevronRight, SkipForward } from "lucide-react";
import { useAnimationStore } from "@/stores/animation-store";

export function TransportControls() {
  const playing = useAnimationStore((s) => s.playing);
  const togglePlay = useAnimationStore((s) => s.togglePlay);
  const setFrame = useAnimationStore((s) => s.setFrame);
  const currentFrame = useAnimationStore((s) => s.currentFrame);
  const totalFrames = useAnimationStore((s) => s.totalFrames);

  const btn =
    "p-1.5 text-text-secondary hover:text-text-primary rounded transition-colors disabled:opacity-30";

  return (
    <div className="flex items-center gap-0.5">
      <button aria-label="Skip to start" className={btn} onClick={() => setFrame(0)}>
        <SkipBack className="w-4 h-4" />
      </button>
      <button
        aria-label="Step back"
        className={btn}
        onClick={() => setFrame(Math.max(0, currentFrame - 1))}
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      <button
        aria-label={playing ? "Pause" : "Play"}
        className={`${btn} bg-bg-raised rounded-full`}
        onClick={togglePlay}
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
      </button>
      <button
        aria-label="Step forward"
        className={btn}
        onClick={() => setFrame(Math.min(totalFrames, currentFrame + 1))}
      >
        <ChevronRight className="w-4 h-4" />
      </button>
      <button aria-label="Skip to end" className={btn} onClick={() => setFrame(totalFrames)}>
        <SkipForward className="w-4 h-4" />
      </button>
    </div>
  );
}
