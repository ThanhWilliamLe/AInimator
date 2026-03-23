import type { ProjectState } from "@/types/project";
import { skeletonHumanoid } from "./skeleton-humanoid";
import { clipWalk } from "./clip-walk";

export const projectState: ProjectState = {
  name: "Test Project",
  path: "/tmp/test-project",
  createdAt: "2026-03-20T09:00:00Z",
  settings: {
    activeBackend: "claude-api",
    defaultExportFormat: "anim",
    previewFps: 30,
    previewLoop: true,
    contextPersistence: "project",
  },
  ui: { sidebarExpanded: true, panelSplitRatio: 0.5 },
  skeleton: skeletonHumanoid,
  clips: [clipWalk],
  context: {
    styleProfile: null,
    references: { clips: [], updatedAt: "2026-03-20T09:00:00Z" },
  },
};
