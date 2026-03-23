// Unit tests for buildBoneObjects (AnimatedScene)
//
// Tests the real exported function -- no copy-paste of production code.

import { describe, it, expect } from "vitest";
import * as THREE from "three";
import type { Skeleton, Bone } from "@/types/skeleton";
import { buildBoneObjects } from "../AnimatedScene";
import {
  createOctahedralBoneGeometry,
  OCTAHEDRAL_VERTEX_COUNT,
} from "../BoneGeometry";

function makeBone(overrides: Partial<Bone> & Pick<Bone, "name" | "path" | "parent">): Bone {
  return {
    restPosition: [0, 0, 0],
    restRotation: [0, 0, 0, 1],
    children: [],
    description: null,
    mappedName: null,
    ...overrides,
  };
}

function makeSkeleton(bones: Bone[]): Skeleton {
  return {
    name: "test-skeleton",
    boneCount: bones.length,
    type: "humanoid",
    bones,
    boneMapping: {},
    validPaths: bones.map((b) => b.path),
  };
}

describe("buildBoneObjects", () => {
  it("returns root Group and boneMap", () => {
    const skeleton = makeSkeleton([
      makeBone({ name: "Hips", path: "Hips", parent: null }),
    ]);
    const result = buildBoneObjects(skeleton);
    expect(result.root).toBeInstanceOf(THREE.Group);
    expect(result.root.name).toBe("skeleton-root");
    expect(result.boneMap).toBeInstanceOf(Map);
    expect(result.boneMap.size).toBe(1);
  });

  it("creates a joint sphere mesh as child of each bone Object3D", () => {
    const skeleton = makeSkeleton([
      makeBone({ name: "Hips", path: "Hips", parent: null }),
      makeBone({
        name: "Spine",
        path: "Hips/Spine",
        parent: "Hips",
        restPosition: [0, 0.2, 0],
      }),
    ]);
    const { boneMap } = buildBoneObjects(skeleton);

    for (const [, obj] of boneMap) {
      const jointChild = obj.children.find(
        (c) => c instanceof THREE.Mesh && c.name.endsWith("-joint"),
      );
      expect(jointChild).toBeDefined();
      expect((jointChild as THREE.Mesh).geometry).toBeInstanceOf(THREE.SphereGeometry);
    }
  });

  it("creates an octahedral bone mesh for child bones connecting back to parent", () => {
    const skeleton = makeSkeleton([
      makeBone({ name: "Hips", path: "Hips", parent: null }),
      makeBone({
        name: "Spine",
        path: "Hips/Spine",
        parent: "Hips",
        restPosition: [0, 0.2, 0],
      }),
    ]);
    const { boneMap } = buildBoneObjects(skeleton);

    // Root bone (Hips) should NOT have a bone mesh (no parent)
    const hipsObj = boneMap.get("Hips")!;
    const hipsBone = hipsObj.children.find(
      (c) => c instanceof THREE.Mesh && c.name.endsWith("-bone"),
    );
    expect(hipsBone).toBeUndefined();

    // Child bone (Spine) should have an octahedral bone mesh
    const spineObj = boneMap.get("Hips/Spine")!;
    const spineBone = spineObj.children.find(
      (c) => c instanceof THREE.Mesh && c.name.endsWith("-bone"),
    );
    expect(spineBone).toBeDefined();
    // Octahedral geometry is a BufferGeometry (not CylinderGeometry)
    expect((spineBone as THREE.Mesh).geometry).toBeInstanceOf(THREE.BufferGeometry);
    // Verify it has the expected octahedral vertex count
    const posAttr = (spineBone as THREE.Mesh).geometry.getAttribute("position");
    expect(posAttr.count).toBe(OCTAHEDRAL_VERTEX_COUNT);
  });

  it("does not create a bone mesh for bones with zero-length offset", () => {
    const skeleton = makeSkeleton([
      makeBone({ name: "Hips", path: "Hips", parent: null }),
      makeBone({
        name: "Spine",
        path: "Hips/Spine",
        parent: "Hips",
        restPosition: [0, 0, 0],
      }),
    ]);
    const { boneMap } = buildBoneObjects(skeleton);

    const spineObj = boneMap.get("Hips/Spine")!;
    const spineBone = spineObj.children.find(
      (c) => c instanceof THREE.Mesh && c.name.endsWith("-bone"),
    );
    expect(spineBone).toBeUndefined();
  });

  it("builds correct parent-child hierarchy", () => {
    const skeleton = makeSkeleton([
      makeBone({ name: "Hips", path: "Hips", parent: null }),
      makeBone({
        name: "Spine",
        path: "Hips/Spine",
        parent: "Hips",
        restPosition: [0, 0.2, 0],
      }),
      makeBone({
        name: "Chest",
        path: "Hips/Spine/Chest",
        parent: "Spine",
        restPosition: [0, 0.15, 0],
      }),
    ]);
    const { root, boneMap } = buildBoneObjects(skeleton);

    const hipsObj = boneMap.get("Hips")!;
    expect(root.children).toContain(hipsObj);

    const spineObj = boneMap.get("Hips/Spine")!;
    expect(hipsObj.children).toContain(spineObj);

    const chestObj = boneMap.get("Hips/Spine/Chest")!;
    expect(spineObj.children).toContain(chestObj);
  });

  it("uses depth-based joint colors", () => {
    const skeleton = makeSkeleton([
      makeBone({ name: "Hips", path: "Hips", parent: null }),
      makeBone({
        name: "Spine",
        path: "Hips/Spine",
        parent: "Hips",
        restPosition: [0, 0.2, 0],
      }),
    ]);
    const { boneMap } = buildBoneObjects(skeleton);

    const hipsJoint = boneMap.get("Hips")!.children.find(
      (c) => c instanceof THREE.Mesh && c.name.endsWith("-joint"),
    ) as THREE.Mesh;
    const spineJoint = boneMap.get("Hips/Spine")!.children.find(
      (c) => c instanceof THREE.Mesh && c.name.endsWith("-joint"),
    ) as THREE.Mesh;

    // Root (depth 0) and child (depth 1) should have different colors
    const hipsColor = (hipsJoint.material as THREE.MeshStandardMaterial).color;
    const spineColor = (spineJoint.material as THREE.MeshStandardMaterial).color;
    expect(hipsColor.getHexString()).not.toBe(spineColor.getHexString());
  });

  it("uses depth-scaled joint sphere radii", () => {
    const skeleton = makeSkeleton([
      makeBone({ name: "Hips", path: "Hips", parent: null }),
      makeBone({
        name: "Spine",
        path: "Hips/Spine",
        parent: "Hips",
        restPosition: [0, 0.2, 0],
      }),
      makeBone({
        name: "Chest",
        path: "Hips/Spine/Chest",
        parent: "Spine",
        restPosition: [0, 0.15, 0],
      }),
    ]);
    const { boneMap } = buildBoneObjects(skeleton);

    // Each bone should have a joint sphere; deeper bones have smaller radii
    const getJointGeomParams = (path: string) => {
      const joint = boneMap.get(path)!.children.find(
        (c) => c instanceof THREE.Mesh && c.name.endsWith("-joint"),
      ) as THREE.Mesh;
      return (joint.geometry as THREE.SphereGeometry).parameters.radius;
    };

    const hipsRadius = getJointGeomParams("Hips");
    const spineRadius = getJointGeomParams("Hips/Spine");
    const chestRadius = getJointGeomParams("Hips/Spine/Chest");

    // Root should be largest
    expect(hipsRadius).toBeGreaterThan(spineRadius);
    expect(spineRadius).toBeGreaterThan(chestRadius);
  });

  it("shares octahedral geometry for same-length bones (via cache)", () => {
    const skeleton = makeSkeleton([
      makeBone({ name: "Hips", path: "Hips", parent: null }),
      makeBone({
        name: "LeftLeg",
        path: "Hips/LeftLeg",
        parent: "Hips",
        restPosition: [0, 0.2, 0],
      }),
      makeBone({
        name: "RightLeg",
        path: "Hips/RightLeg",
        parent: "Hips",
        restPosition: [0, -0.2, 0],
      }),
    ]);
    const { boneMap } = buildBoneObjects(skeleton);

    const boneMeshes = Array.from(boneMap.values())
      .flatMap((obj) => obj.children)
      .filter(
        (c) => c instanceof THREE.Mesh && c.name.endsWith("-bone"),
      ) as THREE.Mesh[];

    // Both legs have same length (0.2), should share geometry via cache
    expect(boneMeshes.length).toBe(2);
    expect(boneMeshes[0].geometry).toBe(boneMeshes[1].geometry);
  });
});

describe("createOctahedralBoneGeometry", () => {
  it("creates a BufferGeometry with the correct vertex count", () => {
    const geom = createOctahedralBoneGeometry(0.2);
    expect(geom).toBeInstanceOf(THREE.BufferGeometry);
    const posAttr = geom.getAttribute("position");
    // 8 triangular faces * 3 vertices each = 24 vertices
    expect(posAttr.count).toBe(OCTAHEDRAL_VERTEX_COUNT);
    expect(OCTAHEDRAL_VERTEX_COUNT).toBe(24);
  });

  it("has normals computed", () => {
    const geom = createOctahedralBoneGeometry(0.15);
    const normalAttr = geom.getAttribute("normal");
    expect(normalAttr).toBeDefined();
    expect(normalAttr.count).toBe(OCTAHEDRAL_VERTEX_COUNT);
  });

  it("scales width with bone length", () => {
    const shortGeom = createOctahedralBoneGeometry(0.1);
    const longGeom = createOctahedralBoneGeometry(1.0);

    // Extract X extent from vertices (the bulge width)
    const getMaxX = (geom: THREE.BufferGeometry) => {
      const pos = geom.getAttribute("position");
      let maxX = 0;
      for (let i = 0; i < pos.count; i++) {
        maxX = Math.max(maxX, Math.abs(pos.getX(i)));
      }
      return maxX;
    };

    // Longer bone should have wider bulge
    expect(getMaxX(longGeom)).toBeGreaterThan(getMaxX(shortGeom));
  });

  it("respects minimum width for very short bones", () => {
    const tinyGeom = createOctahedralBoneGeometry(0.01);
    const pos = tinyGeom.getAttribute("position");
    let maxX = 0;
    for (let i = 0; i < pos.count; i++) {
      maxX = Math.max(maxX, Math.abs(pos.getX(i)));
    }
    // Minimum half-width should be 0.012 / 2 = 0.006
    expect(maxX).toBeCloseTo(0.006, 3);
  });
});
