import type { ProjectState, ProjectSettings } from "@/types/project";
import type { AnimationClip } from "@/types/animation";
import type { VersionState } from "@/types/version";
import type { Bone, Skeleton } from "@/types/skeleton";

// Command -> payload -> response type map
export interface IpcCommands {
  create_project: { payload: { projectPath: string; name: string }; response: ProjectState };
  load_project: { payload: { projectPath: string }; response: ProjectState };
  save_project_settings: { payload: { settings: Partial<ProjectSettings> }; response: { ok: boolean } };
  import_skeleton: {
    payload: { bones: Bone[]; boneCount: number; type: "humanoid" | "generic" | "mechanical" };
    response: { skeletonId: string };
  };
  map_bones_heuristic: {
    payload: { skeletonId: string };
    response: { mappings: Record<string, string> };
  };
  map_bones_llm: {
    payload: { skeletonId: string };
    response: { mappings: Record<string, string> };
  };
  save_bone_mapping: {
    payload: { skeletonId: string; mappings: Record<string, string> };
    response: { updatedSkeleton: Skeleton };
  };
  describe_bones: {
    payload: { descriptions: Record<string, string> };
    response: { updatedSkeleton: Skeleton };
  };
  import_anim_file: { payload: { filePath: string }; response: AnimationClip };
  save_clip: { payload: { clipId: string; clipData: AnimationClip }; response: { ok: boolean } };
  delete_clip: { payload: { clipId: string }; response: { ok: boolean } };
  duplicate_clip: {
    payload: { sourceClipId: string; newClipName: string };
    response: { clip: AnimationClip };
  };
  rename_clip: { payload: { clipId: string; newName: string }; response: { ok: boolean } };
  generate_animation: {
    payload: { clipId: string; clipName: string; prompt: string; skeletonId: string };
    response: { requestId: string };
  };
  tweak_animation: {
    payload: {
      clipId: string;
      prompt: string;
      currentClipData: AnimationClip;
      referencedClipId?: string;
    };
    response: { requestId: string };
  };
  vary_animation: {
    payload: {
      sourceClipId: string;
      prompt: string;
      newClipName: string;
      referencedClipId?: string;
    };
    response: { requestId: string };
  };
  analyze_context: {
    payload: { clipIds: string[]; correction?: string };
    response: { requestId: string };
  };
  clear_session: { payload: { clipId: string }; response: { ok: boolean } };
  update_context_references: { payload: { clipIds: string[] }; response: { ok: boolean } };
  confirm_context: {
    payload: { styleProfile: import("@/types/context").StyleProfile; referenceClipIds: string[] };
    response: { ok: boolean };
  };
  "version:push_undo": {
    payload: { clipId: string; clipData: AnimationClip; description: string };
    response: { ok: boolean; undoDepth: number };
  };
  "version:undo": {
    payload: { clipId: string };
    response: {
      clip: AnimationClip;
      description: string;
      undoDepth: number;
      redoDepth: number;
    } | null;
  };
  "version:redo": {
    payload: { clipId: string };
    response: {
      clip: AnimationClip;
      description: string;
      undoDepth: number;
      redoDepth: number;
    } | null;
  };
  "version:save_snapshot": {
    payload: { clipId: string; name: string; parentSnapshotId?: string };
    response: { snapshotId: string; createdAt: string };
  };
  "version:restore_snapshot": {
    payload: { clipId: string; snapshotId: string };
    response: { clip: AnimationClip; snapshotName: string };
  };
  "version:delete_snapshot": {
    payload: { clipId: string; snapshotId: string };
    response: { ok: boolean; reparentedChildren: string[] };
  };
  "version:rename_snapshot": {
    payload: { clipId: string; snapshotId: string; newName: string };
    response: { ok: boolean };
  };
  "version:branch_from": {
    payload: { clipId: string; sourceSnapshotId: string; branchName: string };
    response: { snapshotId: string; clip: AnimationClip; createdAt: string };
  };
  "version:list_versions": { payload: { clipId: string }; response: VersionState };
  "version:get_disk_usage": {
    payload: { clipId: string };
    response: { undoBytes: number; snapshotBytes: number; snapshotCount: number };
  };
  set_api_key: { payload: { apiKey: string }; response: { ok: boolean } };
  export_clips: {
    payload: { clipIds: string[]; targetDir: string; format: string };
    response: { exportedPaths: string[] };
  };
}

type CommandName = keyof IpcCommands;

// Mock handler registry -- populated by mock.ts in dev/test
type MockHandler<C extends CommandName> = (
  payload: IpcCommands[C]["payload"],
) => Promise<IpcCommands[C]["response"]>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockHandlers = new Map<string, MockHandler<any>>();

export function registerMockHandler<C extends CommandName>(
  command: C,
  handler: MockHandler<C>,
): void {
  mockHandlers.set(command, handler as unknown as MockHandler<CommandName>);
}

export function clearMockHandlers(): void {
  mockHandlers.clear();
}

export async function invoke<C extends CommandName>(
  command: C,
  payload: IpcCommands[C]["payload"],
): Promise<IpcCommands[C]["response"]> {
  const mock = mockHandlers.get(command);
  if (mock) {
    return mock(payload) as Promise<IpcCommands[C]["response"]>;
  }

  // Production: delegate to Tauri.
  // All Rust commands use `payload: T` as parameter name, so wrap accordingly.
  const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
  return tauriInvoke(command, { payload });
}

// DEV: Expose invoke for test bridge
if (import.meta.env.DEV) {
  (window as any).__tauriInvoke = invoke;
}
