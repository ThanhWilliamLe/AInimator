// src/types/skeleton.ts
export interface Bone {
  name: string;
  parent: string | null;
  path: string;
  restPosition: [number, number, number];
  restRotation: [number, number, number, number];
  children: string[];
  description: string | null;
  mappedName: string | null;
}

export interface Skeleton {
  name: string;
  boneCount: number;
  type: "humanoid" | "generic" | "mechanical";
  bones: Bone[];
  boneMapping: Record<string, string>;
  validPaths: string[];
}
