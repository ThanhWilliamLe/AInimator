import type {
  LlmCompletePayload,
  LlmErrorPayload,
  LlmRetryingPayload,
  CliStatusPayload,
  UndoBufferChangedPayload,
  SnapshotChangedPayload,
} from "@/types/ipc";

export interface IpcEvents {
  "llm:complete": LlmCompletePayload;
  "llm:error": LlmErrorPayload;
  "llm:retrying": LlmRetryingPayload;
  "llm:streaming-chunk": { clipId: string; partialText: string };
  "cli:status-changed": CliStatusPayload;
  "version:undo-buffer-changed": UndoBufferChangedPayload;
  "version:snapshot-changed": SnapshotChangedPayload;
}

type EventName = keyof IpcEvents;
type UnlistenFn = () => void;
type EventHandler<E extends EventName> = (payload: IpcEvents[E]) => void;

// Mock listener registry
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockListeners = new Map<string, Set<EventHandler<any>>>();

export function emitMockEvent<E extends EventName>(event: E, payload: IpcEvents[E]): void {
  const listeners = mockListeners.get(event);
  if (listeners) {
    for (const handler of listeners) {
      handler(payload);
    }
  }
}

export function clearMockListeners(): void {
  mockListeners.clear();
}

export async function listen<E extends EventName>(
  event: E,
  handler: EventHandler<E>,
): Promise<UnlistenFn> {
  // Mock registry for dev/test
  if (!mockListeners.has(event)) {
    mockListeners.set(event, new Set());
  }
  const listeners = mockListeners.get(event)!;
  listeners.add(handler as EventHandler<EventName>);
  const removeMock = () => { listeners.delete(handler as EventHandler<EventName>); };

  // Production: also register with Tauri
  try {
    const { listen: tauriListen } = await import("@tauri-apps/api/event");
    const unlisten = await tauriListen(event, (e) => handler(e.payload as IpcEvents[E]));
    return () => { removeMock(); unlisten(); };
  } catch {
    // Tauri not available (dev/test mode) -- mock-only is fine
    return removeMock;
  }
}
