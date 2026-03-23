// src/components/conversation/PromptSuggestions.tsx

interface PromptSuggestionsProps {
  onSelect: (prompt: string) => void;
}

const suggestions = [
  "Idle animation, weight shifting side to side",
  "Walk cycle, confident stride",
  "Jump, anticipation and landing",
  "Wave hello, friendly and casual",
];

export function PromptSuggestions({ onSelect }: PromptSuggestionsProps) {
  return (
    <div className="flex flex-wrap justify-center gap-2 mt-4">
      {suggestions.map((prompt) => (
        <button
          key={prompt}
          type="button"
          onClick={() => onSelect(prompt)}
          className="bg-bg-raised text-text-secondary hover:bg-bg-hover text-xs px-3 py-1.5 rounded-full cursor-pointer transition-colors"
        >
          {prompt}
        </button>
      ))}
    </div>
  );
}
