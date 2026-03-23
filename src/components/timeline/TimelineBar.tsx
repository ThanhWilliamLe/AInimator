import { TransportControls } from "./TransportControls";
import { ScrubTrack } from "./ScrubTrack";
import { TimelineInfo } from "./TimelineInfo";

export function TimelineBar() {
  return (
    <div
      className="flex flex-col bg-bg-surface"
      style={{ boxShadow: "0 -2px 6px rgba(0,0,0,0.3)" }}
    >
      <div className="flex items-center h-8 px-2 gap-1">
        <TransportControls />
        <ScrubTrack />
      </div>
      <div className="flex items-center h-7 px-2 border-t border-border/30">
        <TimelineInfo />
      </div>
    </div>
  );
}
