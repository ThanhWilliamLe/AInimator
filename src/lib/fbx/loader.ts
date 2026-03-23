// src/lib/fbx/loader.ts
import * as THREE from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { extractBones, detectSkeletonType } from "./skeleton-extractor";
import type { Bone } from "@/types/skeleton";

export interface FBXImportResult {
  bones: Bone[];
  boneCount: number;
  type: "humanoid" | "generic";
  animations: THREE.AnimationClip[];
  scene: THREE.Group;
}

export async function loadFBX(file: File): Promise<FBXImportResult> {
  const loader = new FBXLoader();
  const arrayBuffer = await file.arrayBuffer();

  return new Promise((resolve, reject) => {
    try {
      const group = loader.parse(arrayBuffer, "");

      // Find skeleton root
      let skeletonRoot: THREE.Bone | null = null;
      group.traverse((child) => {
        if (child instanceof THREE.Bone && !skeletonRoot) {
          // Walk up to find the root bone
          let current: THREE.Object3D = child;
          while (current.parent instanceof THREE.Bone) {
            current = current.parent;
          }
          skeletonRoot = current as THREE.Bone;
        }
      });

      if (!skeletonRoot) {
        reject(new Error("No skeleton found in FBX file"));
        return;
      }

      const bones = extractBones(skeletonRoot);
      const type = detectSkeletonType(bones);

      resolve({
        bones,
        boneCount: bones.length,
        type,
        animations: group.animations ?? [],
        scene: group,
      });
    } catch (err) {
      reject(new Error(`Failed to parse FBX: ${err instanceof Error ? err.message : String(err)}`));
    }
  });
}
