import { Component, type ErrorInfo, type ReactNode } from "react";
import { FolderOpen, Palette, History, Settings, PanelLeftClose, PanelLeft } from "lucide-react";
import { useUIStore, type SidebarTab } from "@/stores/ui-store";
import { ProjectTab } from "./ProjectTab";
import { ContextTab } from "./ContextTab";
import { VersionsTab } from "./VersionsTab";
import { SettingsTab } from "./SettingsTab";

/** Error boundary that catches render errors in sidebar tabs. */
class TabErrorBoundary extends Component<
  { children: ReactNode; tabName: string },
  { hasError: boolean; error: string }
> {
  state = { hasError: false, error: "" };
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Sidebar tab error:`, error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-2 text-sm text-error">
          <p className="font-medium">{this.props.tabName} failed to render</p>
          <p className="text-xs text-text-muted mt-1">Check the console for details</p>
        </div>
      );
    }
    return this.props.children;
  }
}

const tabs: { id: SidebarTab; icon: typeof FolderOpen; label: string }[] = [
  { id: "project", icon: FolderOpen, label: "Project" },
  { id: "context", icon: Palette, label: "Context" },
  { id: "versions", icon: History, label: "Versions" },
  { id: "settings", icon: Settings, label: "Settings" },
];

const tabContent: Record<SidebarTab, React.ComponentType> = {
  project: ProjectTab,
  context: ContextTab,
  versions: VersionsTab,
  settings: SettingsTab,
};

export function Sidebar() {
  const expanded = useUIStore((s) => s.sidebarExpanded);
  const activeTab = useUIStore((s) => s.sidebarTab);
  const setTab = useUIStore((s) => s.setSidebarTab);
  const toggle = useUIStore((s) => s.toggleSidebar);
  const ActiveContent = tabContent[activeTab];

  return (
    <aside
      role="complementary"
      className={`flex bg-bg-surface transition-all ${expanded ? "w-64" : "w-12"}`}
      style={{ borderRight: "1px solid rgba(255,255,255,0.04)", boxShadow: "var(--shadow-md)" }}
    >
      <div
        className="flex flex-col items-center py-2 gap-1 w-12 flex-shrink-0"
        style={{ background: "var(--bg-deep)" }}
      >
        {tabs.map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            role="tab"
            aria-selected={activeTab === id}
            aria-label={label}
            title={label}
            className={`relative p-2 rounded-md text-text-muted hover:text-text-secondary hover:bg-bg-hover ${activeTab === id ? "text-accent" : ""}`}
            style={{
              transition: `color var(--duration-fast) ease, background var(--duration-fast) ease`,
            }}
            onClick={() => setTab(id)}
          >
            {activeTab === id && (
              <span
                className="absolute left-0 top-1/2 w-0.5 rounded-r-full bg-accent"
                style={{
                  height: "60%",
                  transform: "translateY(-50%) scaleY(1)",
                  animation: `scaleY var(--duration-normal) ease-out`,
                  transformOrigin: "center",
                }}
              />
            )}
            <Icon className="w-5 h-5" />
          </button>
        ))}
        <div className="flex-1" />
        <button
          onClick={toggle}
          aria-label="Toggle sidebar"
          className="p-2 text-text-muted hover:text-text-secondary rounded-md hover:bg-bg-hover transition-colors"
        >
          {expanded ? <PanelLeftClose className="w-5 h-5" /> : <PanelLeft className="w-5 h-5" />}
        </button>
      </div>
      {expanded && (
        <div
          className="flex-1 overflow-y-auto p-3"
          style={{ borderLeft: "1px solid rgba(255,255,255,0.04)" }}
        >
          <TabErrorBoundary key={activeTab} tabName={tabs.find((t) => t.id === activeTab)?.label ?? activeTab}>
            <ActiveContent />
          </TabErrorBoundary>
        </div>
      )}
    </aside>
  );
}
