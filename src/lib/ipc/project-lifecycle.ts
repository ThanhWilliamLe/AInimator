// src/lib/ipc/project-lifecycle.ts
//
// Project lifecycle operations: create, open, import.
// These functions orchestrate IPC calls and store updates
// for the full project load/create flow.

import { invoke } from "./invoke";
import { useProjectStore } from "@/stores/project-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useContextStore } from "@/stores/context-store";
import { useVersionStore } from "@/stores/version-store";
import { useConversationStore } from "@/stores/conversation-store";
import { useAnimationStore } from "@/stores/animation-store";

/**
 * Load project from IPC response and populate all stores.
 */
function populateStores(project: import("@/types/project").ProjectState) {
  useProjectStore.getState().loadProject({
    name: project.name,
    path: project.path,
    clips: project.clips ?? [],
    skeleton: project.skeleton ?? null,
  });

  if (project.settings) {
    useSettingsStore.getState().loadSettings(project.settings);
  }

  if (project.context?.styleProfile) {
    useContextStore.getState().setStyleProfile(project.context.styleProfile);
  }
  if (project.context?.references?.clips) {
    useContextStore.getState().setReferenceClipIds(project.context.references.clips);
  }

  // Reset version and conversation stores
  useVersionStore.getState().reset();
  useConversationStore.getState().setActiveClipId(null);

  // Auto-select first clip if available, otherwise reset to empty
  const loadedClips = project.clips ?? [];
  if (loadedClips.length > 0) {
    const firstClip = loadedClips[0];
    useProjectStore.getState().setActiveClipId(firstClip.id);
    useConversationStore.getState().setActiveClipId(firstClip.id);
    useVersionStore.getState().setActiveClipId(firstClip.id);
    const totalFrames = Math.round(firstClip.duration * firstClip.fps);
    useAnimationStore.getState().resetForClip(totalFrames, firstClip.loop);

    // Pre-load version info so VersionsTab has data on first render
    invoke("version:list_versions", { clipId: firstClip.id })
      .then((versions) => {
        useVersionStore.getState().loadVersions(firstClip.id, versions.undo, versions.snapshots);
      })
      .catch(() => {
        /* non-critical */
      });
  } else {
    useAnimationStore.getState().resetForClip(0, true);
  }
}

/**
 * Create a new project.
 */
export async function createProject(projectPath: string, name: string): Promise<void> {
  // Preserve the user's onboarding backend choice before populateStores overwrites it
  const chosenBackend = useSettingsStore.getState().activeBackend;

  const project = await invoke("create_project", { projectPath, name });
  populateStores(project);

  // Restore the user's backend choice (populateStores loaded server defaults)
  const serverDefault = useSettingsStore.getState().activeBackend;
  if (chosenBackend !== serverDefault) {
    useSettingsStore.getState().setActiveBackend(chosenBackend);
    await invoke("save_project_settings", {
      settings: { activeBackend: chosenBackend },
    });
  }
}

/**
 * Open an existing project.
 */
export async function openProject(projectPath: string): Promise<void> {
  const project = await invoke("load_project", { projectPath });
  populateStores(project);
}

/**
 * Close the current project and reset all stores.
 */
export function closeProject(): void {
  useProjectStore.getState().closeProject();
  useContextStore.getState().reset();
  useVersionStore.getState().reset();
  useConversationStore.getState().setActiveClipId(null);
  useAnimationStore.getState().resetForClip(0, true);
}

/**
 * Import a skeleton from FBX bone data.
 */
export async function importSkeleton(
  bones: import("@/types/skeleton").Bone[],
  boneCount: number,
  type: "humanoid" | "generic" | "mechanical",
): Promise<string> {
  const { skeletonId } = await invoke("import_skeleton", { bones, boneCount, type });
  return skeletonId;
}

/**
 * Import an .anim file and add the clip to the project.
 */
export async function importAnimFile(filePath: string): Promise<void> {
  const clip = await invoke("import_anim_file", { filePath });
  useProjectStore.getState().addClip(clip);
  useProjectStore.getState().setActiveClipId(clip.id);
  useConversationStore.getState().setActiveClipId(clip.id);
  useVersionStore.getState().setActiveClipId(clip.id);

  const totalFrames = Math.round(clip.duration * clip.fps);
  useAnimationStore.getState().resetForClip(totalFrames, clip.loop);
}
