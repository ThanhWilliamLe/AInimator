// src/lib/engine/__tests__/patch-merge.test.ts
import { describe, it, expect } from "vitest";
import { mergePatch } from "../patch-merge";
import { clipWalk } from "@/test/fixtures/clip-walk";
import type { PatchData } from "@/types/animation";

describe("mergePatch", () => {
  it("replaces matching curves", () => {
    const patch: PatchData = {
      schema: "ai-animator-patch-v1",
      targetClip: clipWalk.id,
      curves: [
        {
          bonePath: "Hips",
          property: "position",
          axis: "y",
          keyframes: [
            { t: 0, v: 1.0, ti: 0, to: 0 },
            { t: 1, v: 1.0, ti: 0, to: 0 },
          ],
        },
      ],
      metadata: {
        description: "Raised hips",
        createdBy: "tweak",
        sourcePrompt: "raise the hips",
        parentClip: clipWalk.id,
        createdAt: "2026-03-22T00:00:00Z",
        backend: "claude-api",
      },
    };

    const merged = mergePatch(clipWalk, patch);

    // Original had 2 curves, patch replaces 1 (Hips.position.y)
    expect(merged.curves.length).toBe(2);

    const hipsCurve = merged.curves.find(
      (c) => c.bonePath === "Hips" && c.property === "position" && c.axis === "y",
    );
    expect(hipsCurve?.keyframes[0].v).toBe(1.0); // patched value, not 0.95
  });

  it("adds new curves that did not exist", () => {
    const patch: PatchData = {
      schema: "ai-animator-patch-v1",
      targetClip: clipWalk.id,
      curves: [
        {
          bonePath: "Hips",
          property: "position",
          axis: "x",
          keyframes: [
            { t: 0, v: 0, ti: 0, to: 0 },
            { t: 1, v: 0.5, ti: 0, to: 0 },
          ],
        },
      ],
      metadata: {
        description: "Added lateral movement",
        createdBy: "tweak",
        sourcePrompt: "add side-to-side",
        parentClip: clipWalk.id,
        createdAt: "2026-03-22T00:00:00Z",
        backend: "claude-api",
      },
    };

    const merged = mergePatch(clipWalk, patch);

    // Original had 2 curves, patch adds 1 new
    expect(merged.curves.length).toBe(3);
  });

  it("preserves unmentioned curves", () => {
    const patch: PatchData = {
      schema: "ai-animator-patch-v1",
      targetClip: clipWalk.id,
      curves: [
        {
          bonePath: "Hips",
          property: "position",
          axis: "y",
          keyframes: [{ t: 0, v: 2.0, ti: 0, to: 0 }],
        },
      ],
      metadata: {
        description: "test",
        createdBy: "tweak",
        sourcePrompt: null,
        parentClip: null,
        createdAt: "2026-03-22T00:00:00Z",
        backend: "claude-api",
      },
    };

    const merged = mergePatch(clipWalk, patch);

    // LeftUpperArm rotation.z should still be there
    const armCurve = merged.curves.find(
      (c) => c.bonePath.includes("LeftUpperArm") && c.property === "rotation",
    );
    expect(armCurve).toBeDefined();
    expect(armCurve?.keyframes.length).toBe(3); // unchanged
  });

  it("does not mutate original clip", () => {
    const originalCurveCount = clipWalk.curves.length;
    const patch: PatchData = {
      schema: "ai-animator-patch-v1",
      targetClip: clipWalk.id,
      curves: [
        { bonePath: "NewBone", property: "position", axis: "x", keyframes: [{ t: 0, v: 0, ti: 0, to: 0 }] },
      ],
      metadata: {
        description: "test",
        createdBy: "tweak",
        sourcePrompt: null,
        parentClip: null,
        createdAt: "2026-03-22T00:00:00Z",
        backend: "claude-api",
      },
    };

    mergePatch(clipWalk, patch);
    expect(clipWalk.curves.length).toBe(originalCurveCount);
  });

  it("updates metadata from patch", () => {
    const patch: PatchData = {
      schema: "ai-animator-patch-v1",
      targetClip: clipWalk.id,
      curves: [],
      metadata: {
        description: "New description",
        createdBy: "tweak",
        sourcePrompt: "tweak prompt",
        parentClip: clipWalk.id,
        createdAt: "2026-03-22T12:00:00Z",
        backend: "gemini-cli",
      },
    };

    const merged = mergePatch(clipWalk, patch);
    expect(merged.metadata.description).toBe("New description");
    expect(merged.metadata.createdBy).toBe("tweak");
    expect(merged.metadata.backend).toBe("gemini-cli");
  });
});
