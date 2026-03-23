// src/stores/__tests__/ui-store.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { useUIStore } from "../ui-store";

describe("UIStore", () => {
  beforeEach(() => {
    useUIStore.setState(useUIStore.getInitialState());
  });

  it("starts with sidebar expanded", () => {
    expect(useUIStore.getState().sidebarExpanded).toBe(true);
  });

  it("toggles sidebar", () => {
    useUIStore.getState().toggleSidebar();
    expect(useUIStore.getState().sidebarExpanded).toBe(false);
    useUIStore.getState().toggleSidebar();
    expect(useUIStore.getState().sidebarExpanded).toBe(true);
  });

  it("switches sidebar tab", () => {
    useUIStore.getState().setSidebarTab("context");
    expect(useUIStore.getState().sidebarTab).toBe("context");
  });

  it("updates panel split ratio", () => {
    useUIStore.getState().setPanelSplitRatio(0.3);
    expect(useUIStore.getState().panelSplitRatio).toBe(0.3);
  });

  it("switches viewport mode", () => {
    useUIStore.getState().setViewportMode("compare");
    expect(useUIStore.getState().viewportMode).toBe("compare");
  });
});
