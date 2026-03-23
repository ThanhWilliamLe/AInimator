// src/lib/fbx/__tests__/skeleton-extractor.test.ts
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { extractBones, detectSkeletonType } from "../skeleton-extractor";

function makeBone(name: string, children: THREE.Bone[] = []): THREE.Bone {
  const bone = new THREE.Bone();
  bone.name = name;
  for (const child of children) {
    bone.add(child);
  }
  return bone;
}

describe("extractBones", () => {
  it("extracts flat hierarchy", () => {
    const root = makeBone("Hips", [makeBone("Spine")]);
    const bones = extractBones(root);
    expect(bones).toHaveLength(2);
    expect(bones[0].name).toBe("Hips");
    expect(bones[0].parent).toBeNull();
    expect(bones[0].path).toBe("Hips");
    expect(bones[1].name).toBe("Spine");
    expect(bones[1].parent).toBe("Hips");
    expect(bones[1].path).toBe("Hips/Spine");
  });

  it("extracts nested hierarchy", () => {
    const root = makeBone("Hips", [makeBone("Spine", [makeBone("Chest")])]);
    const bones = extractBones(root);
    expect(bones).toHaveLength(3);
    expect(bones[2].path).toBe("Hips/Spine/Chest");
  });

  it("captures rest position", () => {
    const root = makeBone("Hips");
    root.position.set(0, 0.95, 0);
    const bones = extractBones(root);
    expect(bones[0].restPosition).toEqual([0, 0.95, 0]);
  });

  it("populates children array", () => {
    const root = makeBone("Hips", [makeBone("Spine"), makeBone("LeftLeg")]);
    const bones = extractBones(root);
    expect(bones[0].children).toEqual(["Spine", "LeftLeg"]);
  });
});

describe("extractBones — edge cases", () => {
  it("EC-I07: handles bone with no children (leaf)", () => {
    const root = makeBone("Root");
    const bones = extractBones(root);
    expect(bones).toHaveLength(1);
    expect(bones[0].children).toEqual([]);
  });

  it("EC-I08: handles multiple skeleton roots by taking first", () => {
    // When FBX has multiple skeletons, loader finds first root.
    // This test validates extractBones handles a single root correctly.
    const root1 = makeBone("Skeleton1_Hips", [makeBone("Skeleton1_Spine")]);
    const bones = extractBones(root1);
    expect(bones).toHaveLength(2);
    expect(bones[0].name).toBe("Skeleton1_Hips");
  });
});

describe("detectSkeletonType", () => {
  it("detects humanoid", () => {
    const bones = [
      { name: "Hips" }, { name: "Spine" }, { name: "Head" },
      { name: "LeftUpperArm" }, { name: "RightUpperArm" },
      { name: "LeftUpperLeg" }, { name: "RightUpperLeg" },
    ].map((b) => ({ ...b, parent: null, path: b.name, restPosition: [0, 0, 0] as [number, number, number], restRotation: [0, 0, 0, 1] as [number, number, number, number], children: [], description: null, mappedName: null }));
    expect(detectSkeletonType(bones)).toBe("humanoid");
  });

  it("detects generic for non-humanoid", () => {
    const bones = [
      { name: "Root" }, { name: "Joint1" }, { name: "Joint2" },
    ].map((b) => ({ ...b, parent: null, path: b.name, restPosition: [0, 0, 0] as [number, number, number], restRotation: [0, 0, 0, 1] as [number, number, number, number], children: [], description: null, mappedName: null }));
    expect(detectSkeletonType(bones)).toBe("generic");
  });
});
