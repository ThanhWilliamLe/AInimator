// src/components/layout/WelcomeScreen.tsx
import { Upload, FolderOpen, FolderPlus, Loader2 } from "lucide-react";
import { useCallback, useState } from "react";
// Lazy-import so non-Tauri dev mode doesn't crash on missing native APIs
async function tauriOpen(opts: Record<string, unknown>): Promise<string | null> {
  // Test bridge dialog interception (DEV only)
  if (import.meta.env.DEV) {
    const queue = (window as any).__dialogInterceptQueue;
    if (Array.isArray(queue) && queue.length > 0) {
      return queue.shift();
    }
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  return open(opts) as Promise<string | null>;
}
import { useProjectStore } from "@/stores/project-store";
import { createProject, openProject, importAnimFile } from "@/lib/ipc/project-lifecycle";
import { loadFBXFromPath, finalizeFBXImport } from "@/lib/fbx/import-helpers";
import { FBXAnimationDialog } from "./FBXAnimationDialog";
import { OnboardingDialog } from "./OnboardingDialog";
import type { FBXImportResult } from "@/lib/fbx/loader";
import type * as THREE from "three";

export function WelcomeScreen() {
  const projectName = useProjectStore((s) => s.projectName);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const skeleton = useProjectStore((s) => s.skeleton);
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [pendingFBX, setPendingFBX] = useState<{
    result: FBXImportResult;
    fileName: string;
  } | null>(null);

  const hasProjectNoSkeleton = projectName && !skeleton;

  const importFBXFromPathHandler = useCallback(async (filePath: string) => {
    const result = await loadFBXFromPath(filePath);
    const fileName = filePath.split(/[/\\]/).pop() ?? "model.fbx";

    // If multiple animations, show selection dialog (keep isImporting true)
    if (result.animations.length > 1) {
      setPendingFBX({ result, fileName });
      return "pending-dialog";
    }

    // Single or no animations — finalize immediately
    await finalizeFBXImport(result, fileName);
    return "done";
  }, []);

  const handleAnimationDialogImport = useCallback(
    async (selectedClips: THREE.AnimationClip[]) => {
      if (!pendingFBX) return;
      const { result, fileName } = pendingFBX;
      setPendingFBX(null);
      setIsImporting(true);
      try {
        // Narrow to user-selected clips only
        const narrowed = { ...result, animations: selectedClips };
        await finalizeFBXImport(narrowed, fileName);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsImporting(false);
      }
    },
    [pendingFBX],
  );

  const handleAnimationDialogCancel = useCallback(() => {
    setPendingFBX(null);
    setIsImporting(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback(() => {
    setIsDragOver(false);
  }, []);

  const handleFileImport = useCallback(
    async (filePath: string) => {
      setIsImporting(true);
      setError(null);
      try {
        const ext = filePath.split(".").pop()?.toLowerCase();
        if (ext === "anim") {
          await importAnimFile(filePath);
        } else if (ext === "fbx") {
          const status = await importFBXFromPathHandler(filePath);
          // If showing the animation dialog, keep isImporting true (no flash)
          if (status === "pending-dialog") return;
        } else {
          setError(`Unsupported file type: .${ext}`);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      setIsImporting(false);
    },
    [importFBXFromPathHandler],
  );

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;

      // Collect all file paths (Tauri exposes File.path on desktop)
      const paths: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const filePath = (files[i] as File & { path?: string }).path;
        if (filePath) paths.push(filePath);
      }

      if (paths.length === 0) {
        setError("Drag-drop requires the desktop app. Use the file browser instead.");
        return;
      }

      // Import each file sequentially
      for (const filePath of paths) {
        await handleFileImport(filePath);
      }
    },
    [handleFileImport],
  );

  const handleBrowseFile = useCallback(async () => {
    try {
      const selected = await tauriOpen({
        multiple: false,
        title: "Import model or animation",
        filters: [
          { name: "3D Models", extensions: ["fbx"] },
          { name: "Animations", extensions: ["anim"] },
        ],
      });
      if (selected) {
        await handleFileImport(selected as string);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [handleFileImport]);

  const handleNewProject = useCallback(async () => {
    try {
      const selected = await tauriOpen({ directory: true, title: "Select new project folder" });
      if (selected) {
        const name = (selected as string).split(/[/\\]/).pop() ?? "New Project";
        await createProject(selected as string, name);
        setError(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleOpenProject = useCallback(async () => {
    try {
      const selected = await tauriOpen({ directory: true, title: "Open existing project folder" });
      if (selected) {
        await openProject(selected as string);
        setError(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  // Show onboarding on first launch (no project loaded yet)
  const showOnboarding = !projectName && !onboardingDismissed;

  return (
    <div
      className={`flex flex-col items-center justify-center h-screen gap-6 transition-colors ${isDragOver ? "bg-bg-hover" : "bg-bg-deep"}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {hasProjectNoSkeleton ? (
        <>
          {isImporting ? (
            <Loader2 className="w-16 h-16 text-text-secondary animate-spin" />
          ) : (
            <Upload className="w-16 h-16 text-text-muted" />
          )}
          <div className="text-center">
            <p className="text-lg text-text-primary">
              {isImporting ? "Importing..." : "Drop a rigged model (.fbx) or animation (.anim)"}
            </p>
            {!isImporting && <p className="text-sm text-text-muted mt-2">or</p>}
          </div>
          {!isImporting && (
            <button
              onClick={handleBrowseFile}
              className="px-4 py-2 bg-accent-dim text-accent hover:bg-accent-mid rounded-md text-sm transition-colors"
            >
              Browse files
            </button>
          )}
        </>
      ) : (
        <>
          <div className="text-center mb-4">
            <h1 className="text-3xl font-bold text-text-primary">AInimator</h1>
            <p className="text-sm text-text-muted mt-1">
              Generate and tweak animation clips with LLMs
            </p>
          </div>
          <div className="flex gap-3">
            <button
              onClick={handleNewProject}
              className="flex items-center gap-2 px-4 py-2 rounded-md text-sm text-white font-medium"
              style={{
                background: "var(--accent-strong)",
                boxShadow: "var(--shadow-md)",
                transition: `opacity var(--duration-fast) ease, box-shadow var(--duration-fast) ease`,
              }}
            >
              <FolderPlus className="w-4 h-4" /> New Project
            </button>
            <button
              onClick={handleOpenProject}
              className="flex items-center gap-2 px-4 py-2 bg-bg-raised text-text-primary hover:bg-bg-hover rounded-md text-sm"
              style={{
                boxShadow: "var(--shadow-sm)",
                border: "1px solid rgba(255,255,255,0.04)",
                transition: `background var(--duration-fast) ease`,
              }}
            >
              <FolderOpen className="w-4 h-4" /> Open Project
            </button>
          </div>
        </>
      )}
      {error && <p className="text-sm text-error mt-2">{error}</p>}
      {pendingFBX && (
        <FBXAnimationDialog
          animations={pendingFBX.result.animations}
          onImportSelected={handleAnimationDialogImport}
          onCancel={handleAnimationDialogCancel}
        />
      )}
      {showOnboarding && <OnboardingDialog onComplete={() => setOnboardingDismissed(true)} />}
    </div>
  );
}
