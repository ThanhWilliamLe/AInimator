// src/stores/__tests__/project-store.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { useProjectStore } from "../project-store";
import { useUIStore } from "../ui-store";
import { clipWalk } from "@/test/fixtures/clip-walk";
import { skeletonHumanoid } from "@/test/fixtures/skeleton-humanoid";

describe("ProjectStore", () => {
  beforeEach(() => {
    useProjectStore.setState(useProjectStore.getInitialState());
    useUIStore.setState(useUIStore.getInitialState());
  });

  it("starts with no project loaded", () => {
    expect(useProjectStore.getState().projectName).toBeNull();
    expect(useProjectStore.getState().clips).toEqual([]);
  });

  it("loads a project", () => {
    useProjectStore.getState().loadProject({
      name: "Test",
      path: "/tmp/test",
      clips: [clipWalk],
      skeleton: skeletonHumanoid,
    });
    expect(useProjectStore.getState().projectName).toBe("Test");
    expect(useProjectStore.getState().clips).toHaveLength(1);
    expect(useProjectStore.getState().skeleton).toBeTruthy();
  });

  it("sets active clip", () => {
    useProjectStore.getState().loadProject({
      name: "Test",
      path: "/tmp/test",
      clips: [clipWalk],
      skeleton: skeletonHumanoid,
    });
    useProjectStore.getState().setActiveClipId(clipWalk.id);
    expect(useProjectStore.getState().activeClipId).toBe(clipWalk.id);
  });

  it("closes project", () => {
    useProjectStore.getState().loadProject({
      name: "Test",
      path: "/tmp/test",
      clips: [clipWalk],
      skeleton: skeletonHumanoid,
    });
    useProjectStore.getState().closeProject();
    expect(useProjectStore.getState().projectName).toBeNull();
    expect(useProjectStore.getState().clips).toEqual([]);
  });

  it("adds a clip", () => {
    useProjectStore.getState().addClip(clipWalk);
    expect(useProjectStore.getState().clips).toHaveLength(1);
  });

  it("removes a clip", () => {
    useProjectStore.getState().addClip(clipWalk);
    useProjectStore.getState().removeClip(clipWalk.id);
    expect(useProjectStore.getState().clips).toHaveLength(0);
  });

  it("updates a clip", () => {
    useProjectStore.getState().addClip(clipWalk);
    useProjectStore.getState().updateClip(clipWalk.id, { name: "renamed" });
    expect(useProjectStore.getState().clips[0].name).toBe("renamed");
  });

  it("exits compare mode when removing the compared clip", () => {
    useProjectStore.getState().addClip(clipWalk);
    useUIStore.getState().setViewportMode("compare");
    useUIStore.getState().setCompareClipId(clipWalk.id);

    useProjectStore.getState().removeClip(clipWalk.id);

    expect(useUIStore.getState().viewportMode).toBe("preview");
    expect(useUIStore.getState().compareClipId).toBeNull();
  });
});
