// src/lib/engine/patch-merge.ts
//
// Merges a PatchData into an existing AnimationClip.
// Patch curves replace matching bone/property/axis curves,
// and add new ones for previously unmentioned combinations.

import type { AnimationClip, PatchData, Curve } from "@/types/animation";
import { curveKey } from "./keyframe-builder";

/**
 * Merge patch curves into an existing clip. Returns a new clip object (immutable).
 *
 * Rules:
 * - Matching bone/property/axis → patch curve replaces original
 * - New bone/property/axis → appended
 * - Unmentioned curves → preserved as-is
 * - Metadata is updated from the patch
 */
export function mergePatch(
  clip: AnimationClip,
  patch: PatchData,
): AnimationClip {
  // Index existing curves by key
  const curveMap = new Map<string, Curve>();
  for (const c of clip.curves) {
    curveMap.set(curveKey(c), c);
  }

  // Apply patch curves (replace or add)
  for (const patchCurve of patch.curves) {
    curveMap.set(curveKey(patchCurve), patchCurve);
  }

  return {
    ...clip,
    curves: Array.from(curveMap.values()),
    metadata: {
      ...clip.metadata,
      description: patch.metadata.description || clip.metadata.description,
      createdBy: "tweak",
      sourcePrompt: patch.metadata.sourcePrompt ?? clip.metadata.sourcePrompt,
      createdAt: patch.metadata.createdAt,
      backend: patch.metadata.backend || clip.metadata.backend,
    },
  };
}
