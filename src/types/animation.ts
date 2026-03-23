// src/types/animation.ts
export interface Keyframe {
  t: number;
  v: number;
  ti: number;
  to: number;
}

export interface Curve {
  bonePath: string;
  property: "position" | "rotation" | "scale";
  axis: "x" | "y" | "z" | "w";
  keyframes: Keyframe[];
}

export interface AnimationEvent {
  t: number;
  name: string;
  intParam: number;
  floatParam: number;
  stringParam: string;
}

export interface ClipMetadata {
  description: string;
  createdBy: "generate" | "tweak" | "vary" | "import";
  sourcePrompt: string | null;
  parentClip: string | null;
  createdAt: string;
  backend: string;
}

export interface AnimationClip {
  schema: "ai-animator-clip-v1";
  id: string;
  name: string;
  duration: number;
  fps: number;
  loop: boolean;
  rotationOrder: "ZXY";
  curves: Curve[];
  events: AnimationEvent[];
  _passthrough: unknown;
  metadata: ClipMetadata;
}

export interface PatchData {
  schema: "ai-animator-patch-v1";
  targetClip: string;
  curves: Curve[];
  metadata: ClipMetadata;
}
