// src/lib/hooks/use-import-file-listener.ts
//
// Listens for the custom "app:import-file" event (dispatched by Ctrl+I)
// and routes the file through the appropriate import pipeline.
// Uses shared FBX helpers to avoid duplication (audit I-1, I-2).

import { useEffect, useCallback, useState } from "react";
import { importAnimFile } from "@/lib/ipc/project-lifecycle";
import { loadFBXFromPath, finalizeFBXImport } from "@/lib/fbx/import-helpers";
import type { FBXImportResult } from "@/lib/fbx/loader";
import type * as THREE from "three";

/** State exposed by the hook for the parent component to render UI (e.g., dialog, errors). */
export interface ImportFileState {
  pendingFBX: { result: FBXImportResult; fileName: string } | null;
  importError: string | null;
  clearError: () => void;
  confirmImport: (
    fileName: string,
    result: FBXImportResult,
    selectedClips?: THREE.AnimationClip[],
  ) => Promise<void>;
  cancelImport: () => void;
}

export function useImportFileListener(): ImportFileState {
  const [pendingFBX, setPendingFBX] = useState<{
    result: FBXImportResult;
    fileName: string;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const clearError = useCallback(() => setImportError(null), []);

  const confirmImport = useCallback(
    async (fileName: string, result: FBXImportResult, selectedClips?: THREE.AnimationClip[]) => {
      setPendingFBX(null);
      try {
        // If specific clips were selected, narrow the result's animations
        const narrowed = selectedClips ? { ...result, animations: selectedClips } : result;
        await finalizeFBXImport(narrowed, fileName);
      } catch (err) {
        setImportError(err instanceof Error ? err.message : String(err));
      }
    },
    [],
  );

  const cancelImport = useCallback(() => {
    setPendingFBX(null);
  }, []);

  const handleImportFile = useCallback(async () => {
    setImportError(null);
    try {
      // Test bridge dialog interception (DEV only)
      let selected: string | string[] | null = null;
      if (import.meta.env.DEV) {
        const queue = (window as any).__dialogInterceptQueue;
        if (Array.isArray(queue) && queue.length > 0) {
          selected = queue.shift() as string;
        }
      }
      if (!selected) {
        const { open } = await import("@tauri-apps/plugin-dialog");
        selected = await open({
          multiple: false,
          filters: [
            { name: "3D Models", extensions: ["fbx"] },
            { name: "Animations", extensions: ["anim"] },
          ],
        });
      }
      if (!selected) return;

      const filePath = selected as string;
      const ext = filePath.split(".").pop()?.toLowerCase();

      if (ext === "anim") {
        await importAnimFile(filePath);
      } else if (ext === "fbx") {
        const result = await loadFBXFromPath(filePath);
        const fileName = filePath.split(/[/\\]/).pop() ?? "model.fbx";

        // Multi-animation: surface dialog to parent (fixes I-2)
        if (result.animations.length > 1) {
          setPendingFBX({ result, fileName });
          return;
        }

        await finalizeFBXImport(result, fileName);
      }
    } catch (err) {
      // Dev mode fallback or real error — surface to UI (fixes I-4)
      if (import.meta.env.DEV) {
        try {
          await importAnimFile("mock.anim");
          return;
        } catch {
          // fall through
        }
      }
      setImportError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    const handler = () => {
      void handleImportFile();
    };
    window.addEventListener("app:import-file", handler);
    return () => window.removeEventListener("app:import-file", handler);
  }, [handleImportFile]);

  return { pendingFBX, importError, clearError, confirmImport, cancelImport };
}
