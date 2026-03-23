// src/components/viewport/Viewport.tsx
import { useRef, useCallback, useEffect, type ComponentRef } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { RotateCcw } from "lucide-react";
import { SceneHelpers } from "./SceneHelpers";
import { BoneRenderer } from "./BoneRenderer";
import { AnimatedScene } from "./AnimatedScene";
import { CompareOverlayScene } from "./CompareOverlayScene";
import { useProjectStore } from "@/stores/project-store";
import { useUIStore } from "@/stores/ui-store";

export function Viewport() {
  const skeleton = useProjectStore((s) => s.skeleton);
  const activeClipId = useProjectStore((s) => s.activeClipId);
  const clips = useProjectStore((s) => s.clips);
  const viewportMode = useUIStore((s) => s.viewportMode);
  const compareClipId = useUIStore((s) => s.compareClipId);
  const compareLayout = useUIStore((s) => s.compareLayout);

  const orbitRef = useRef<ComponentRef<typeof OrbitControls>>(null);

  const activeClip = activeClipId ? (clips.find((c) => c.id === activeClipId) ?? null) : null;
  const compareClip = compareClipId ? (clips.find((c) => c.id === compareClipId) ?? null) : null;

  const isCompareMode = viewportMode === "compare" && compareClip !== null && activeClip !== null;
  const isOverlay = isCompareMode && compareLayout === "overlay";
  const isSideBySide = isCompareMode && compareLayout === "side-by-side";

  const handleCameraReset = useCallback(() => {
    orbitRef.current?.reset();
  }, []);

  // Listen for app:reset-camera custom event (dispatched from ViewportHeader)
  useEffect(() => {
    const handler = () => handleCameraReset();
    window.addEventListener("app:reset-camera", handler);
    return () => window.removeEventListener("app:reset-camera", handler);
  }, [handleCameraReset]);

  return (
    <div className="relative w-full h-full">
      <Canvas camera={{ position: [2, 2, 2], fov: 50 }} className="bg-bg-deep">
        <OrbitControls
          ref={orbitRef}
          mouseButtons={{
            LEFT: undefined,
            MIDDLE: 2, // pan
            RIGHT: 0, // orbit
          }}
          enableDamping
        />
        <SceneHelpers />
        {skeleton && isSideBySide ? (
          <>
            <group position={[-1, 0, 0]}>
              <AnimatedScene skeleton={skeleton} clip={activeClip} />
            </group>
            <group position={[1, 0, 0]}>
              <AnimatedScene skeleton={skeleton} clip={compareClip} />
            </group>
          </>
        ) : skeleton && isOverlay ? (
          <>
            <AnimatedScene skeleton={skeleton} clip={activeClip} />
            <CompareOverlayScene skeleton={skeleton} clip={compareClip} />
          </>
        ) : skeleton && activeClip ? (
          <AnimatedScene skeleton={skeleton} clip={activeClip} />
        ) : (
          skeleton && <BoneRenderer skeleton={skeleton} />
        )}
      </Canvas>
      {/* Compare mode label */}
      {isCompareMode && (
        <div className="absolute top-2 left-0 right-0 flex justify-center gap-8 pointer-events-none">
          <span className="text-xs text-text-secondary bg-bg-surface/80 px-2 py-1 rounded flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-blue-400" />
            {activeClip.name} (current)
          </span>
          <span className="text-xs text-text-secondary bg-bg-surface/80 px-2 py-1 rounded flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-orange-400" />
            {compareClip.name} (compare{isOverlay ? ", overlay" : ""})
          </span>
        </div>
      )}
      {/* Camera reset button */}
      <button
        onClick={handleCameraReset}
        className="absolute bottom-2 right-2 p-1.5 bg-bg-raised/80 hover:bg-bg-hover/80 text-text-secondary hover:text-text-primary rounded transition-colors"
        aria-label="Reset camera"
        title="Reset camera"
      >
        <RotateCcw className="w-4 h-4" />
      </button>
    </div>
  );
}
