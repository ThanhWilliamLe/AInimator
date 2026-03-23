// src/lib/fbx/skeleton-extractor.ts
import * as THREE from "three";
import type { Bone } from "@/types/skeleton";

export function extractBones(skeletonRoot: THREE.Bone): Bone[] {
  const bones: Bone[] = [];

  function traverse(bone: THREE.Bone, parentName: string | null, parentPath: string) {
    const path = parentPath ? `${parentPath}/${bone.name}` : bone.name;
    const pos = bone.position;
    const quat = bone.quaternion;

    bones.push({
      name: bone.name,
      parent: parentName,
      path,
      restPosition: [pos.x, pos.y, pos.z],
      restRotation: [quat.x, quat.y, quat.z, quat.w],
      children: bone.children.filter((c): c is THREE.Bone => c instanceof THREE.Bone).map((c) => c.name),
      description: null,
      mappedName: null,
    });

    for (const child of bone.children) {
      if (child instanceof THREE.Bone) {
        traverse(child, bone.name, path);
      }
    }
  }

  traverse(skeletonRoot, null, "");
  return bones;
}

export function detectSkeletonType(bones: Bone[]): "humanoid" | "generic" {
  const names = new Set(bones.map((b) => b.name.toLowerCase()));
  const humanoidMarkers = ["hips", "spine", "head", "leftupperarm", "rightupperarm", "leftupperleg", "rightupperleg"];
  const matchCount = humanoidMarkers.filter((m) => [...names].some((n) => n.includes(m))).length;
  return matchCount >= 4 ? "humanoid" : "generic";
}
