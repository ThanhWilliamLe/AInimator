// src/components/conversation/TypingIndicator.tsx
import { useState, useEffect } from "react";

function getPhaseLabel(seconds: number): string {
  if (seconds < 5) return "Sending prompt to LLM...";
  if (seconds < 15) return "LLM is thinking...";
  if (seconds < 30) return "Generating keyframes...";
  if (seconds < 60) return "Still working — complex animations take longer...";
  if (seconds < 120) return "Still running — this is a large generation...";
  return "Still alive — waiting for LLM response...";
}

function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

export function TypingIndicator() {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setElapsed((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="inline-flex items-center gap-2 px-3 py-2 bg-bg-raised rounded-lg">
      <div className="flex items-center gap-1">
        <span className="w-1.5 h-1.5 bg-accent rounded-full animate-bounce [animation-delay:0ms]" />
        <span className="w-1.5 h-1.5 bg-accent rounded-full animate-bounce [animation-delay:150ms]" />
        <span className="w-1.5 h-1.5 bg-accent rounded-full animate-bounce [animation-delay:300ms]" />
      </div>
      <div className="flex flex-col">
        <span className="text-xs text-accent">{getPhaseLabel(elapsed)}</span>
        <span className="text-[10px] text-text-muted">{formatElapsed(elapsed)} elapsed</span>
      </div>
    </div>
  );
}
