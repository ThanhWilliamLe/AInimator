// src/lib/ipc/__tests__/project-lifecycle.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { installMockHandlers } from "../mock";
import { createProject, openProject, closeProject } from "../project-lifecycle";
import { clearMockHandlers } from "../invoke";
import { useProjectStore } from "@/stores/project-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useContextStore } from "@/stores/context-store";
import { useVersionStore } from "@/stores/version-store";
import { useAnimationStore } from "@/stores/animation-store";

describe("Project Lifecycle", () => {
  beforeEach(() => {
    clearMockHandlers();
    installMockHandlers();
    useProjectStore.setState(useProjectStore.getInitialState());
    useSettingsStore.setState(useSettingsStore.getInitialState());
    useContextStore.setState(useContextStore.getInitialState());
    useVersionStore.setState(useVersionStore.getInitialState());
    useAnimationStore.setState(useAnimationStore.getInitialState());
  });

  it("createProject populates project store", async () => {
    await createProject("/tmp/new-project", "My Project");
    const state = useProjectStore.getState();
    expect(state.projectName).toBe("My Project");
  });

  it("openProject loads project data", async () => {
    await openProject("/tmp/existing-project");
    const state = useProjectStore.getState();
    expect(state.projectName).toBe("Test Project");
    expect(state.skeleton).not.toBeNull();
  });

  it("closeProject resets all stores", async () => {
    await openProject("/tmp/existing-project");
    closeProject();
    expect(useProjectStore.getState().projectName).toBeNull();
    expect(useProjectStore.getState().skeleton).toBeNull();
    expect(useProjectStore.getState().clips).toEqual([]);
  });

  it("openProject resets version store", async () => {
    useVersionStore.getState().loadVersions("c_old", {
      entries: [], currentIndex: 0, undoDepth: 5, redoDepth: 0, maxSlots: 20,
    }, []);
    await openProject("/tmp/existing-project");
    expect(useVersionStore.getState().undoByClip).toEqual({});
  });

  it("openProject resets animation playback", async () => {
    useAnimationStore.getState().setFrame(50);
    useAnimationStore.getState().play();
    await openProject("/tmp/existing-project");
    expect(useAnimationStore.getState().currentFrame).toBe(0);
    expect(useAnimationStore.getState().playing).toBe(false);
  });
});
