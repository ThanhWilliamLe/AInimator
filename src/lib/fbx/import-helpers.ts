// src/lib/fbx/import-helpers.ts
//
// Shared FBX import utilities used by both WelcomeScreen and the Ctrl+I hook.
// Extracted to avoid duplication (audit I-1).

import { readFile } from "@tauri-apps/plugin-fs";
import { importSkeleton } from "@/lib/ipc/project-lifecycle";
import { useProjectStore } from "@/stores/project-store";
import { loadFBX } from "./loader";
import type { FBXImportResult } from "./loader";
import type { Skeleton } from "@/types/skeleton";

/**
 * Read a file from a disk path via Tauri's fs plugin.
 */
export async function readFileFromPath(filePath: string): Promise<ArrayBuffer> {
  const bytes = await readFile(filePath);
  return bytes.buffer as ArrayBuffer;
}

/**
 * Build a Skeleton object from an FBX import result and register it with the backend.
 * Returns the skeleton ID.
 */
export async function finalizeFBXImport(
  result: FBXImportResult,
  fileName: string,
): Promise<string> {
  const skeletonId = await importSkeleton(result.bones, result.boneCount, result.type);

  const skeletonObj: Skeleton = {
    name: fileName.replace(/\.fbx$/i, ""),
    boneCount: result.boneCount,
    type: result.type,
    bones: result.bones,
    boneMapping: Object.fromEntries(
      result.bones.filter((b) => b.mappedName).map((b) => [b.name, b.mappedName!]),
    ),
    validPaths: result.bones.map((b) => b.path),
  };

  useProjectStore.getState().setSkeleton(skeletonObj, skeletonId);
  return skeletonId;
}

/**
 * Load an FBX file from a disk path.
 * Returns the parsed result (bones, animations, scene).
 */
export async function loadFBXFromPath(filePath: string): Promise<FBXImportResult> {
  const arrayBuffer = await readFileFromPath(filePath);
  const fileName = filePath.split(/[/\\]/).pop() ?? "model.fbx";
  const file = new File([arrayBuffer], fileName, {
    type: "application/octet-stream",
  });
  return loadFBX(file);
}
