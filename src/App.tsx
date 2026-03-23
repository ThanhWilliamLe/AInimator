// src/App.tsx
import { useProjectStore } from "@/stores/project-store";
import { AppShell } from "@/components/layout/AppShell";
import { WelcomeScreen } from "@/components/layout/WelcomeScreen";
import { useIpcEvents } from "@/lib/ipc/use-ipc-events";

function App() {
  // Register IPC event listeners once at app root
  useIpcEvents();

  const projectName = useProjectStore((s) => s.projectName);
  const skeleton = useProjectStore((s) => s.skeleton);

  // Show welcome when no project loaded OR project loaded but no model imported
  if (!projectName || !skeleton) {
    return <WelcomeScreen />;
  }

  return <AppShell />;
}

export default App;
