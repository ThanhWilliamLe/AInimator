// src/stores/ui-store.ts
import { create } from "zustand";

export type SidebarTab = "project" | "context" | "versions" | "settings";
export type ViewportMode = "preview" | "compare";
export type CompareLayout = "side-by-side" | "overlay";

interface UIState {
  sidebarExpanded: boolean;
  sidebarTab: SidebarTab;
  panelSplitRatio: number;
  viewportMode: ViewportMode;
  compareClipId: string | null;
  compareLayout: CompareLayout;
  selectedBonePath: string | null;
  toggleSidebar: () => void;
  setSidebarTab: (tab: SidebarTab) => void;
  setPanelSplitRatio: (ratio: number) => void;
  setViewportMode: (mode: ViewportMode) => void;
  setCompareClipId: (clipId: string | null) => void;
  setCompareLayout: (layout: CompareLayout) => void;
  setSelectedBonePath: (path: string | null) => void;
}

export const useUIStore = create<UIState>()((set) => ({
  sidebarExpanded: true,
  sidebarTab: "project",
  panelSplitRatio: 0.5,
  viewportMode: "preview",
  compareClipId: null,
  compareLayout: "side-by-side",
  selectedBonePath: null,
  toggleSidebar: () => set((s) => ({ sidebarExpanded: !s.sidebarExpanded })),
  setSidebarTab: (tab) => set({ sidebarTab: tab }),
  setPanelSplitRatio: (ratio) => set({ panelSplitRatio: ratio }),
  setViewportMode: (mode) => set({ viewportMode: mode }),
  setCompareClipId: (clipId) => set({ compareClipId: clipId }),
  setCompareLayout: (layout) => set({ compareLayout: layout }),
  setSelectedBonePath: (path) => set({ selectedBonePath: path }),
}));

// DEV: Expose store for test bridge
if (import.meta.env.DEV) {
  (window as any).__zustandStores ??= {};
  (window as any).__zustandStores.ui = useUIStore;
}
