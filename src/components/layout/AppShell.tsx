// src/components/layout/AppShell.tsx
import { TitleBar } from "./TitleBar";
import { ResizablePanel } from "./ResizablePanel";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { ConversationPanel } from "@/components/conversation/ConversationPanel";
import { Viewport } from "@/components/viewport/Viewport";
import { ViewportHeader } from "@/components/viewport/ViewportHeader";
import { TimelineBar } from "@/components/timeline/TimelineBar";
import { FBXAnimationDialog } from "./FBXAnimationDialog";
import { useUIStore } from "@/stores/ui-store";
import { useKeyboardShortcuts } from "@/lib/hooks/use-keyboard-shortcuts";
import { useMenuEventListener } from "@/lib/hooks/use-menu-events";
import { useImportFileListener } from "@/lib/hooks/use-import-file-listener";

export function AppShell() {
  const panelRatio = useUIStore((s) => s.panelSplitRatio);
  const setPanelRatio = useUIStore((s) => s.setPanelSplitRatio);

  // Register global keyboard shortcuts
  useKeyboardShortcuts();

  // Bridge native menu-bar events to the same handlers
  useMenuEventListener();

  // Listen for app:import-file events (Ctrl+I) — exposes dialog state
  const { pendingFBX, importError, clearError, confirmImport, cancelImport } =
    useImportFileListener();

  return (
    <div className="flex flex-col h-screen bg-bg-deep text-text-primary">
      <TitleBar />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <ResizablePanel
          ratio={panelRatio}
          onRatioChange={setPanelRatio}
          left={<ConversationPanel />}
          right={
            <div className="flex flex-col h-full">
              <ViewportHeader />
              <div className="flex-1 min-h-0">
                <Viewport />
              </div>
              <TimelineBar />
            </div>
          }
        />
      </div>
      {/* Ctrl+I FBX multi-animation dialog */}
      {pendingFBX && (
        <FBXAnimationDialog
          animations={pendingFBX.result.animations}
          onImportSelected={(clips) => confirmImport(pendingFBX.fileName, pendingFBX.result, clips)}
          onCancel={cancelImport}
        />
      )}
      {/* Ctrl+I import error toast */}
      {importError && (
        <div
          className="fixed bottom-4 right-4 z-50 bg-error/15 text-error text-sm px-4 py-2 rounded-lg flex items-center gap-2"
          style={{ boxShadow: "var(--shadow-lg)", border: "1px solid rgba(255,255,255,0.04)" }}
        >
          <span>{importError}</span>
          <button
            onClick={clearError}
            className="text-error/60 hover:text-text-primary text-xs ml-2"
          >
            dismiss
          </button>
        </div>
      )}
    </div>
  );
}
