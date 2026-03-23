import type { AnimationClip } from "@/types/animation";

export const clipWalk: AnimationClip = {
  schema: "ai-animator-clip-v1",
  id: "c_test1",
  name: "walk-confident",
  duration: 1.0,
  fps: 30,
  loop: true,
  rotationOrder: "ZXY",
  curves: [
    {
      bonePath: "Hips",
      property: "position",
      axis: "y",
      keyframes: [
        { t: 0.0, v: 0.95, ti: 0, to: 0 },
        { t: 0.5, v: 0.97, ti: 0, to: 0 },
        { t: 1.0, v: 0.95, ti: 0, to: 0 },
      ],
    },
    {
      bonePath: "Hips/Spine/Chest/LeftShoulder/LeftUpperArm",
      property: "rotation",
      axis: "z",
      keyframes: [
        { t: 0.0, v: -10.0, ti: 0, to: 2.5 },
        { t: 0.5, v: 10.0, ti: 2.5, to: -2.5 },
        { t: 1.0, v: -10.0, ti: -2.5, to: 0 },
      ],
    },
  ],
  events: [
    { t: 0.25, name: "PlayFootstep", intParam: 0, floatParam: 0, stringParam: "" },
    { t: 0.75, name: "PlayFootstep", intParam: 1, floatParam: 0, stringParam: "" },
  ],
  _passthrough: null,
  metadata: {
    description: "Confident walk loop -- forward lean, strong heel strikes",
    createdBy: "generate",
    sourcePrompt: "confident walk cycle",
    parentClip: null,
    createdAt: "2026-03-20T14:30:00Z",
    backend: "claude-api",
  },
};
