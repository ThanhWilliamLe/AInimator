// src/lib/engine/__tests__/keyframe-builder.test.ts
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { sampleCurve, buildKeyframeTracks, buildThreeClip, curveKey } from "../keyframe-builder";
import { clipWalk } from "@/test/fixtures/clip-walk";
import type { Curve } from "@/types/animation";

describe("sampleCurve", () => {
  it("samples constant value for single keyframe", () => {
    const { times, values } = sampleCurve([{ t: 0, v: 5, ti: 0, to: 0 }], 1.0, 10);
    expect(times.length).toBe(11); // 0 through 10 frames
    expect(values.every((v) => v === 5)).toBe(true);
  });

  it("returns correct frame count at endpoints", () => {
    const kfs = [
      { t: 0, v: 0, ti: 0, to: 0 },
      { t: 1, v: 10, ti: 0, to: 0 },
    ];
    const { times, values } = sampleCurve(kfs, 1.0, 30);
    expect(times.length).toBe(31); // 0..30
    expect(times[0]).toBe(0);
    expect(times[30]).toBeCloseTo(1.0, 5);
    expect(values[0]).toBeCloseTo(0, 1);
    expect(values[30]).toBeCloseTo(10, 1);
  });

  it("handles smooth ease (ti=0, to=0) with Hermite interpolation", () => {
    const kfs = [
      { t: 0, v: 0, ti: 0, to: 0 },
      { t: 1, v: 1, ti: 0, to: 0 },
    ];
    const { values } = sampleCurve(kfs, 1.0, 10);
    // Midpoint should be 0.5 for ease-in-out Hermite
    expect(values[5]).toBeCloseTo(0.5, 2);
    // But the curve should be smooth (S-shaped), not linear
    // value at t=0.25 should be less than 0.25 (easing in)
    expect(values[2]).toBeLessThan(0.25); // frame 2 = t=0.2
  });

  it("handles linear tangents (ti=slope, to=slope)", () => {
    // slope = (1-0)/(1-0) = 1
    const kfs = [
      { t: 0, v: 0, ti: 0, to: 1 },
      { t: 1, v: 1, ti: 1, to: 0 },
    ];
    const { values } = sampleCurve(kfs, 1.0, 10);
    // Should be approximately linear
    for (let i = 0; i <= 10; i++) {
      expect(values[i]).toBeCloseTo(i / 10, 1);
    }
  });

  it("returns empty values for empty keyframes", () => {
    const { times, values } = sampleCurve([], 1.0, 10);
    expect(times.length).toBe(11);
    expect(values.every((v) => v === 0)).toBe(true);
  });

  it("clamps before first keyframe", () => {
    const kfs = [
      { t: 0.5, v: 3, ti: 0, to: 0 },
      { t: 1.0, v: 6, ti: 0, to: 0 },
    ];
    const { values } = sampleCurve(kfs, 1.0, 10);
    // Frames 0-4 (t=0..0.4) are before first keyframe → clamp to 3
    expect(values[0]).toBe(3);
    expect(values[4]).toBe(3);
  });
});

describe("buildKeyframeTracks", () => {
  it("creates NumberKeyframeTrack for position curves", () => {
    const curves: Curve[] = [
      {
        bonePath: "Hips",
        property: "position",
        axis: "y",
        keyframes: [
          { t: 0, v: 0.95, ti: 0, to: 0 },
          { t: 1, v: 0.95, ti: 0, to: 0 },
        ],
      },
    ];
    const tracks = buildKeyframeTracks(curves, 1.0, 30);
    expect(tracks.length).toBe(1);
    expect(tracks[0]).toBeInstanceOf(THREE.NumberKeyframeTrack);
    expect(tracks[0].name).toBe("Hips.position[1]"); // y=index 1
  });

  it("creates QuaternionKeyframeTrack for rotation curves", () => {
    const curves: Curve[] = [
      {
        bonePath: "Hips",
        property: "rotation",
        axis: "x",
        keyframes: [
          { t: 0, v: 0, ti: 0, to: 0 },
          { t: 1, v: 90, ti: 0, to: 0 },
        ],
      },
    ];
    const tracks = buildKeyframeTracks(curves, 1.0, 30);
    expect(tracks.length).toBe(1);
    expect(tracks[0]).toBeInstanceOf(THREE.QuaternionKeyframeTrack);
    expect(tracks[0].name).toBe("Hips.quaternion");
  });

  it("groups multiple rotation axes into one QuaternionKeyframeTrack", () => {
    const curves: Curve[] = [
      { bonePath: "Hips", property: "rotation", axis: "x", keyframes: [{ t: 0, v: 0, ti: 0, to: 0 }, { t: 1, v: 45, ti: 0, to: 0 }] },
      { bonePath: "Hips", property: "rotation", axis: "y", keyframes: [{ t: 0, v: 0, ti: 0, to: 0 }, { t: 1, v: 90, ti: 0, to: 0 }] },
      { bonePath: "Hips", property: "rotation", axis: "z", keyframes: [{ t: 0, v: 0, ti: 0, to: 0 }, { t: 1, v: 30, ti: 0, to: 0 }] },
    ];
    const tracks = buildKeyframeTracks(curves, 1.0, 30);
    // Should produce exactly 1 quaternion track, not 3
    expect(tracks.length).toBe(1);
    expect(tracks[0]).toBeInstanceOf(THREE.QuaternionKeyframeTrack);
  });

  it("converts Euler degrees to quaternion correctly for ZXY order", () => {
    // 90 degrees around X axis
    const curves: Curve[] = [
      { bonePath: "Bone", property: "rotation", axis: "x", keyframes: [{ t: 0, v: 90, ti: 0, to: 0 }] },
    ];
    const tracks = buildKeyframeTracks(curves, 0, 30);
    expect(tracks.length).toBe(1);
    const values = (tracks[0] as THREE.QuaternionKeyframeTrack).values;
    // A 90° X rotation in quaternion form
    const expected = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0, "ZXY"));
    expect(values[0]).toBeCloseTo(expected.x, 4);
    expect(values[1]).toBeCloseTo(expected.y, 4);
    expect(values[2]).toBeCloseTo(expected.z, 4);
    expect(values[3]).toBeCloseTo(expected.w, 4);
  });

  it("uses last segment of bone path as object name", () => {
    const curves: Curve[] = [
      { bonePath: "Hips/Spine/Chest", property: "position", axis: "x", keyframes: [{ t: 0, v: 0, ti: 0, to: 0 }] },
    ];
    const tracks = buildKeyframeTracks(curves, 0, 30);
    expect(tracks[0].name).toBe("Chest.position[0]");
  });

  it("handles scale curves", () => {
    const curves: Curve[] = [
      { bonePath: "Root", property: "scale", axis: "x", keyframes: [{ t: 0, v: 1, ti: 0, to: 0 }, { t: 1, v: 2, ti: 0, to: 0 }] },
    ];
    const tracks = buildKeyframeTracks(curves, 1.0, 30);
    expect(tracks.length).toBe(1);
    expect(tracks[0]).toBeInstanceOf(THREE.NumberKeyframeTrack);
    expect(tracks[0].name).toBe("Root.scale[0]");
  });
});

describe("buildThreeClip", () => {
  it("builds a complete AnimationClip from clip data", () => {
    const threeClip = buildThreeClip(clipWalk);
    expect(threeClip).toBeInstanceOf(THREE.AnimationClip);
    expect(threeClip.name).toBe("walk-confident");
    expect(threeClip.duration).toBe(1.0);
    // 1 position track + 1 quaternion track
    expect(threeClip.tracks.length).toBe(2);
  });
});

describe("curveKey", () => {
  it("generates unique key from bonePath|property|axis", () => {
    const c: Curve = { bonePath: "Hips", property: "position", axis: "y", keyframes: [] };
    expect(curveKey(c)).toBe("Hips|position|y");
  });
});
