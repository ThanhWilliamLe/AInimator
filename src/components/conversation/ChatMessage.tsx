// src/components/conversation/ChatMessage.tsx
import type { ConversationMessage } from "@/types/conversation";

interface ChatMessageProps {
  message: ConversationMessage;
}

export function ChatMessage({ message }: ChatMessageProps) {
  if (message.type === "user-prompt") {
    return (
      <div className="flex justify-end animate-fade-in-up">
        <div
          className="max-w-[80%] px-3 py-2 rounded-lg bg-accent-dim text-text-primary text-sm"
          style={{ boxShadow: "var(--shadow-sm)" }}
        >
          {message.content}
        </div>
      </div>
    );
  }

  if (message.type === "ai-response") {
    return (
      <div className="flex justify-start animate-fade-in-up">
        <div
          className="max-w-[80%] px-3 py-2 rounded-lg bg-bg-raised text-text-secondary text-sm"
          style={{ boxShadow: "var(--shadow-sm)" }}
        >
          {message.content}
        </div>
      </div>
    );
  }

  if (message.type === "error") {
    return (
      <div className="flex justify-start animate-fade-in-up">
        <div className="max-w-[80%] px-3 py-2 rounded-lg border border-error/50 bg-error/10 text-error text-sm">
          {message.content}
        </div>
      </div>
    );
  }

  if (message.type === "system-status") {
    return (
      <div className="flex justify-center animate-fade-in-up">
        <span className="text-xs text-text-muted">{message.content}</span>
      </div>
    );
  }

  return null;
}
