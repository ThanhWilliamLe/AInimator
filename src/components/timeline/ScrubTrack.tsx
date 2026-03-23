import { useCallback, useRef, useEffect, useMemo } from "react";
import { useAnimationStore } from "@/stores/animation-store";
import { useProjectStore } from "@/stores/project-store";

export function ScrubTrack() {
  const currentFrame = useAnimationStore((s) => s.currentFrame);
  const totalFrames = useAnimationStore((s) => s.totalFrames);
  const setFrame = useAnimationStore((s) => s.setFrame);
  const fps = useAnimationStore((s) => s.fps);
  const activeClipId = useProjectStore((s) => s.activeClipId);
  const clips = useProjectStore((s) => s.clips);
  const activeClip = activeClipId ? (clips.find((c) => c.id === activeClipId) ?? null) : null;

  // Extract unique keyframe times from active clip curves
  const keyframeTimes = useMemo(() => {
    if (!activeClip) return [];
    const timeSet = new Set<number>();
    for (const curve of activeClip.curves) {
      for (const kf of curve.keyframes) {
        timeSet.add(kf.t);
      }
    }
    return Array.from(timeSet).sort((a, b) => a - b);
  }, [activeClip]);

  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const progress = totalFrames > 0 ? currentFrame / totalFrames : 0;

  const seekToPosition = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track || totalFrames === 0) return;
      const rect = track.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      setFrame(Math.round(ratio * totalFrames));
    },
    [totalFrames, setFrame],
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      draggingRef.current = true;
      seekToPosition(e.clientX);
    },
    [seekToPosition],
  );

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      seekToPosition(e.clientX);
    };

    const handleMouseUp = () => {
      draggingRef.current = false;
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [seekToPosition]);

  return (
    <div
      ref={trackRef}
      className="flex-1 h-6 bg-bg-deep shadow-inset rounded-sm cursor-pointer relative mx-2 select-none"
      onMouseDown={handleMouseDown}
      role="slider"
      aria-label="Scrub track"
      aria-valuemin={0}
      aria-valuemax={totalFrames}
      aria-valuenow={currentFrame}
    >
      <div className="h-full bg-accent-mid rounded-sm" style={{ width: `${progress * 100}%` }} />
      {/* Keyframe diamond markers */}
      {totalFrames > 0 &&
        keyframeTimes.map((time) => {
          const frame = Math.round(time * fps);
          const pct = (frame / totalFrames) * 100;
          return (
            <div
              key={time}
              className="absolute top-1/2 -translate-y-1/2 pointer-events-none"
              style={{
                left: `${pct}%`,
                width: 4,
                height: 4,
                marginLeft: -2,
                backgroundColor: "var(--accent)",
                transform: "translateY(-50%) rotate(45deg)",
              }}
            />
          );
        })}
      <div
        className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-accent -ml-1.5"
        style={{ left: `${progress * 100}%` }}
      />
    </div>
  );
}
