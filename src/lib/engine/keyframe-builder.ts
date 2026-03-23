// src/lib/engine/keyframe-builder.ts
//
// Converts AnimationClip JSON curves → Three.js KeyframeTrack objects.
// Handles Euler-degree → quaternion conversion for rotation curves,
// and tangent-aware sampling for animation fidelity.

import * as THREE from "three";
import type { AnimationClip, Curve, Keyframe } from "@/types/animation";

/**
 * Evaluate a cubic Hermite spline at parameter `t` between two keyframes.
 * ti/to are tangent-in/out slopes in value-per-second.
 */
function hermite(k0: Keyframe, k1: Keyframe, t: number): number {
  const dt = k1.t - k0.t;
  if (dt <= 0) return k0.v;
  const u = (t - k0.t) / dt; // 0..1
  const u2 = u * u;
  const u3 = u2 * u;
  // Hermite basis
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  // Tangent magnitudes scaled by interval
  const m0 = k0.to * dt;
  const m1 = k1.ti * dt;
  return h00 * k0.v + h10 * m0 + h01 * k1.v + h11 * m1;
}

/**
 * Sample a single curve at uniform FPS intervals using Hermite interpolation.
 * Returns times[] and values[] arrays.
 */
export function sampleCurve(
  keyframes: Keyframe[],
  duration: number,
  fps: number,
): { times: number[]; values: number[] } {
  const frameCount = Math.max(1, Math.round(duration * fps));
  const times: number[] = [];
  const values: number[] = [];

  let ki = 0; // current keyframe segment
  for (let f = 0; f <= frameCount; f++) {
    const t = Math.min((f / frameCount) * duration, duration);
    times.push(t);

    if (keyframes.length === 0) {
      values.push(0);
      continue;
    }
    if (keyframes.length === 1) {
      values.push(keyframes[0].v);
      continue;
    }

    // Clamp to endpoints
    if (t <= keyframes[0].t) {
      values.push(keyframes[0].v);
      continue;
    }
    if (t >= keyframes[keyframes.length - 1].t) {
      values.push(keyframes[keyframes.length - 1].v);
      continue;
    }

    // Advance segment
    while (ki < keyframes.length - 2 && keyframes[ki + 1].t < t) {
      ki++;
    }
    values.push(hermite(keyframes[ki], keyframes[ki + 1], t));
  }

  return { times, values };
}

/** Curve key for dedup / merge lookup */
export function curveKey(c: Curve): string {
  return `${c.bonePath}|${c.property}|${c.axis}`;
}

/**
 * Build a bone-path → property → object-path mapping for Three.js.
 * Three.js AnimationMixer targets objects by name, so we use the last
 * segment of the bone path (the actual bone name).
 */
function boneObjectName(bonePath: string): string {
  const parts = bonePath.split("/");
  return parts[parts.length - 1];
}

/**
 * Build Three.js KeyframeTracks from a set of curves.
 * Position/scale curves become NumberKeyframeTracks.
 * Rotation curves are grouped per-bone and converted to QuaternionKeyframeTracks.
 */
export function buildKeyframeTracks(
  curves: Curve[],
  duration: number,
  fps: number,
): THREE.KeyframeTrack[] {
  const tracks: THREE.KeyframeTrack[] = [];

  // Group rotation curves by bone+property for quaternion assembly
  const rotationGroups = new Map<
    string,
    { x?: Curve; y?: Curve; z?: Curve }
  >();

  for (const curve of curves) {
    if (curve.property === "rotation") {
      const key = `${curve.bonePath}|rotation`;
      const group = rotationGroups.get(key) ?? {};
      if (curve.axis === "x" || curve.axis === "y" || curve.axis === "z") {
        group[curve.axis] = curve;
      }
      rotationGroups.set(key, group);
      continue;
    }

    // Position and scale: direct number tracks
    const { times, values } = sampleCurve(curve.keyframes, duration, fps);
    const axisIdx = { x: 0, y: 1, z: 2, w: 3 }[curve.axis];
    const objName = boneObjectName(curve.bonePath);
    const threeProp = curve.property === "position" ? "position" : "scale";
    const trackName = `${objName}.${threeProp}`;

    // Three.js vector tracks need all 3 components; we only have one axis.
    // Use a per-axis track with the array index suffix.
    const indexedTrackName = `${trackName}[${axisIdx}]`;
    tracks.push(
      new THREE.NumberKeyframeTrack(
        indexedTrackName,
        new Float32Array(times),
        new Float32Array(values),
      ),
    );
  }

  // Build quaternion tracks from grouped Euler rotation curves
  for (const [key, group] of rotationGroups) {
    const bonePath = key.replace("|rotation", "");
    const objName = boneObjectName(bonePath);

    // Sample each axis
    const xSampled = group.x
      ? sampleCurve(group.x.keyframes, duration, fps)
      : null;
    const ySampled = group.y
      ? sampleCurve(group.y.keyframes, duration, fps)
      : null;
    const zSampled = group.z
      ? sampleCurve(group.z.keyframes, duration, fps)
      : null;

    // Determine sample count from whichever axis exists
    const refSampled = xSampled ?? ySampled ?? zSampled;
    if (!refSampled) continue;

    const frameCount = refSampled.times.length;
    const times = new Float32Array(refSampled.times);
    const quaternions = new Float32Array(frameCount * 4);

    const euler = new THREE.Euler(0, 0, 0, "ZXY");
    const quat = new THREE.Quaternion();

    for (let i = 0; i < frameCount; i++) {
      const xDeg = xSampled ? xSampled.values[i] : 0;
      const yDeg = ySampled ? ySampled.values[i] : 0;
      const zDeg = zSampled ? zSampled.values[i] : 0;

      euler.set(
        THREE.MathUtils.degToRad(xDeg),
        THREE.MathUtils.degToRad(yDeg),
        THREE.MathUtils.degToRad(zDeg),
      );
      quat.setFromEuler(euler);

      quaternions[i * 4] = quat.x;
      quaternions[i * 4 + 1] = quat.y;
      quaternions[i * 4 + 2] = quat.z;
      quaternions[i * 4 + 3] = quat.w;
    }

    tracks.push(
      new THREE.QuaternionKeyframeTrack(
        `${objName}.quaternion`,
        times,
        quaternions,
      ),
    );
  }

  return tracks;
}

/**
 * Build a Three.js AnimationClip from our data model.
 */
export function buildThreeClip(clip: AnimationClip): THREE.AnimationClip {
  const tracks = buildKeyframeTracks(clip.curves, clip.duration, clip.fps);
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
