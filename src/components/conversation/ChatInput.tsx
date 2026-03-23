// src/components/conversation/ChatInput.tsx
import { SendHorizontal } from "lucide-react";
import { forwardRef, useCallback, useImperativeHandle, useRef } from "react";

interface ChatInputProps {
  onSend: (message: string) => void;
  disabled: boolean;
}

export const ChatInput = forwardRef<HTMLTextAreaElement, ChatInputProps>(
  ({ onSend, disabled }, ref) => {
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    // Expose the internal textarea ref to parent via forwarded ref
    useImperativeHandle(ref, () => textareaRef.current as HTMLTextAreaElement);

    const handleSend = useCallback(() => {
      const value = textareaRef.current?.value.trim();
      if (!value) return;
      onSend(value);
      if (textareaRef.current) {
        textareaRef.current.value = "";
        textareaRef.current.blur();
      }
    }, [onSend]);

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          handleSend();
        }
      },
      [handleSend],
    );

    return (
      <div className="flex items-end gap-2 p-3 border-t border-border">
        <textarea
          ref={textareaRef}
          role="textbox"
          placeholder="Describe an animation or ask for changes..."
          disabled={disabled}
          onKeyDown={handleKeyDown}
          rows={1}
          className="flex-1 bg-bg-raised text-text-primary text-sm rounded-md px-3 py-2 resize-none border border-border-active focus:border-accent/30 focus:outline-none disabled:opacity-50 placeholder:text-text-muted"
          style={{ boxShadow: "var(--shadow-inset)" }}
        />
        <button
          onClick={handleSend}
          disabled={disabled}
          className="p-2 bg-accent-dim text-text-secondary hover:text-text-primary disabled:opacity-50 transition-colors rounded-full"
          aria-label="Send message"
        >
          <SendHorizontal className="w-5 h-5" />
        </button>
      </div>
    );
  },
);

ChatInput.displayName = "ChatInput";
