import type { Skeleton } from "@/types/skeleton";

export const skeletonHumanoid: Skeleton = {
  name: "Warrior_Rig",
  boneCount: 5,
  type: "humanoid",
  bones: [
    { name: "Hips", parent: null, path: "Hips", restPosition: [0, 0.95, 0], restRotation: [0, 0, 0, 1], children: ["Spine", "LeftUpperLeg", "RightUpperLeg"], description: null, mappedName: null },
    { name: "Spine", parent: "Hips", path: "Hips/Spine", restPosition: [0, 0.12, 0], restRotation: [0, 0, 0, 1], children: ["Chest"], description: null, mappedName: null },
    { name: "Chest", parent: "Spine", path: "Hips/Spine/Chest", restPosition: [0, 0.15, 0], restRotation: [0, 0, 0, 1], children: ["LeftShoulder", "RightShoulder"], description: null, mappedName: null },
    { name: "LeftShoulder", parent: "Chest", path: "Hips/Spine/Chest/LeftShoulder", restPosition: [0.1, 0, 0], restRotation: [0, 0, 0, 1], children: ["LeftUpperArm"], description: null, mappedName: null },
    { name: "LeftUpperArm", parent: "LeftShoulder", path: "Hips/Spine/Chest/LeftShoulder/LeftUpperArm", restPosition: [0.2, 0, 0], restRotation: [0, 0, 0, 1], children: [], description: null, mappedName: null },
  ],
  boneMapping: {},
  validPaths: ["Hips", "Hips/Spine", "Hips/Spine/Chest", "Hips/Spine/Chest/LeftShoulder", "Hips/Spine/Chest/LeftShoulder/LeftUpperArm"],
};
