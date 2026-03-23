// src/lib/ipc/mock.ts
//
// Mock IPC handlers for development and testing.
// Generate/tweak/vary commands return a requestId immediately,
// then emit an llm:complete event after a short delay to simulate
// the async LLM flow.

import { registerMockHandler } from "./invoke";
import { emitMockEvent } from "./events";
import { clipWalk } from "@/test/fixtures/clip-walk";
import { projectState } from "@/test/fixtures/project-state";
import type { AnimationClip } from "@/types/animation";

let mockRequestCounter = 0;
function nextRequestId(): string {
  return `r_mock${++mockRequestCounter}`;
}

function generateMockClip(clipId: string, clipName: string): AnimationClip {
  return {
    ...clipWalk,
    id: clipId,
    name: clipName,
    metadata: {
      ...clipWalk.metadata,
      createdAt: new Date().toISOString(),
    },
  };
}

export function installMockHandlers(): void {
  // ── Project lifecycle ────────────────────────────────────
  registerMockHandler("create_project", async ({ name }) => ({
    ...projectState,
    name,
    clips: [],
    skeleton: null,
  }));

  registerMockHandler("load_project", async () => projectState);

  registerMockHandler("save_project_settings", async () => ({ ok: true }));

  // ── Skeleton / Bones ─────────────────────────────────────
  registerMockHandler("import_skeleton", async () => ({ skeletonId: "s_mock1" }));

  registerMockHandler("map_bones_heuristic", async () => ({ mappings: {} }));

  registerMockHandler("map_bones_llm", async () => ({ mappings: {} }));

  registerMockHandler("save_bone_mapping", async () => ({
    updatedSkeleton: projectState.skeleton!,
  }));

  registerMockHandler("describe_bones", async () => ({ updatedSkeleton: projectState.skeleton! }));

  // ── Clip CRUD ────────────────────────────────────────────
  registerMockHandler("import_anim_file", async () => clipWalk);

  registerMockHandler("save_clip", async () => ({ ok: true }));

  registerMockHandler("delete_clip", async () => ({ ok: true }));

  registerMockHandler("duplicate_clip", async ({ newClipName }) => ({
    clip: { ...clipWalk, id: "c_dup01", name: newClipName },
  }));

  registerMockHandler("rename_clip", async () => ({ ok: true }));

  // ── LLM Generation (async — emit event after delay) ─────
  registerMockHandler("generate_animation", async ({ clipId, clipName }) => {
    const requestId = nextRequestId();
    // Simulate async LLM completion
    setTimeout(() => {
      emitMockEvent("llm:complete", {
        clipId,
        result: {
          requestId,
          schema: "ai-animator-clip-v1",
          clip: generateMockClip(clipId, clipName),
          patch: null,
          styleProfile: null,
          isNewClip: true,
          isCorrection: false,
        },
      });
    }, 500);
    return { requestId };
  });

  registerMockHandler("tweak_animation", async ({ clipId }) => {
    const requestId = nextRequestId();
    setTimeout(() => {
      emitMockEvent("llm:complete", {
        clipId,
        result: {
          requestId,
          schema: "ai-animator-clip-v1",
          clip: generateMockClip(clipId, `${clipId}-tweaked`),
          patch: null,
          styleProfile: null,
          isNewClip: false,
          isCorrection: false,
        },
      });
    }, 500);
    return { requestId };
  });

  registerMockHandler("vary_animation", async ({ sourceClipId, newClipName }) => {
    const requestId = nextRequestId();
    const newClipId = `c_${Math.random().toString(36).slice(2, 7)}`;
    setTimeout(() => {
      emitMockEvent("llm:complete", {
        clipId: sourceClipId,
        result: {
          requestId,
          schema: "ai-animator-clip-v1",
          clip: generateMockClip(newClipId, newClipName),
          patch: null,
          styleProfile: null,
          isNewClip: true,
          isCorrection: false,
        },
      });
    }, 500);
    return { requestId };
  });

  registerMockHandler("analyze_context", async ({ correction }) => {
    const requestId = nextRequestId();
    const isCorrection = Boolean(correction);
    const summary = isCorrection
      ? `Corrected: ${correction} — updated style analysis`
      : "Grounded, weighty animations with strong arcs and overshoots";
    setTimeout(() => {
      emitMockEvent("llm:complete", {
        clipId: "context",
        result: {
          requestId,
          schema: "ai-animator-style-v1",
          clip: clipWalk, // placeholder — not used for style results
          patch: null,
          styleProfile: {
            version: 1,
            summary,
            tags: isCorrection ? ["corrected", "updated"] : ["grounded", "snappy", "exaggerated"],
            metrics: { speed: "medium", weight: "heavy" },
            referenceClips: [],
            analyzedAt: new Date().toISOString(),
          },
          isNewClip: false,
          isCorrection,
        },
      });
    }, 500);
    return { requestId };
  });

  // ── Session ──────────────────────────────────────────────
  registerMockHandler("clear_session", async () => ({ ok: true }));

  registerMockHandler("update_context_references", async () => ({ ok: true }));

  registerMockHandler("confirm_context", async () => ({ ok: true }));

  // ── API Key ─────────────────────────────────────────────
  registerMockHandler("set_api_key", async () => ({ ok: true }));

  // ── Export ───────────────────────────────────────────────
  registerMockHandler("export_clips", async ({ clipIds }) => ({
    exportedPaths: clipIds.map((id: string) => `/mock/export/${id}.anim`),
  }));

  // ── Version system ───────────────────────────────────────
  registerMockHandler("version:push_undo", async () => ({ ok: true, undoDepth: 1 }));

  registerMockHandler("version:undo", async () => ({
    clip: clipWalk,
    description: "Undo: previous state",
    undoDepth: 0,
    redoDepth: 1,
  }));

  registerMockHandler("version:redo", async () => ({
    clip: clipWalk,
    description: "Redo: restored state",
    undoDepth: 1,
    redoDepth: 0,
  }));

  registerMockHandler("version:save_snapshot", async () => {
    const snapshotId = `n_${Math.random().toString(36).slice(2, 7)}`;
    return { snapshotId, createdAt: new Date().toISOString() };
  });

  registerMockHandler("version:restore_snapshot", async () => ({
    clip: clipWalk,
    snapshotName: "test",
  }));

  registerMockHandler("version:delete_snapshot", async () => ({
    ok: true,
    reparentedChildren: [],
  }));

  registerMockHandler("version:rename_snapshot", async () => ({ ok: true }));

  registerMockHandler("version:branch_from", async () => ({
    snapshotId: "n_br1",
    clip: clipWalk,
    createdAt: new Date().toISOString(),
  }));

  registerMockHandler("version:list_versions", async () => ({
    undo: { entries: [], currentIndex: 0, undoDepth: 0, redoDepth: 0, maxSlots: 20 },
    snapshots: [],
  }));

  registerMockHandler("version:get_disk_usage", async () => ({
    undoBytes: 0,
    snapshotBytes: 0,
    snapshotCount: 0,
  }));
}
