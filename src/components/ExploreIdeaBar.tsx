import React, { useState } from 'react';
import { Lightbulb, Sparkles, X } from 'lucide-react';
import { buildDay1IdeaExampleChips } from '../utils/onboardingActivation';

export interface ExploreIdeaBarProps {
  nicheLabel?: string | null;
  showExampleChips?: boolean;
  onSubmitIdea: (rawIdea: string) => void;
}

export const ExploreIdeaBar: React.FC<ExploreIdeaBarProps> = ({
  nicheLabel,
  showExampleChips = false,
  onSubmitIdea,
}) => {
  const [idea, setIdea] = useState('');
  const exampleChips = buildDay1IdeaExampleChips(nicheLabel);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = idea.trim();
    if (!clean) return;
    onSubmitIdea(clean);
  };

  const handleChipClick = (chipText: string) => {
    setIdea(chipText);
    onSubmitIdea(chipText);
  };

  return (
    <div
      data-testid="explore-idea-bar"
      className="rounded-xl border border-white/[0.09] bg-[#111215] p-2.5 sm:p-3 space-y-2 min-w-0 max-w-full"
    >
      <form
        onSubmit={handleSubmit}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0"
      >
        <div className="relative flex-1 min-w-0">
          <Lightbulb
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#7c3aed]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="Have a rough idea? Type a topic or hook..."
            aria-label="Have a rough idea? Type a topic or hook"
            data-testid="explore-idea-input"
            className="w-full min-w-0 min-h-[44px] rounded-lg border border-white/[0.1] bg-[#191a1f] pl-9 pr-10 py-2 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
          />
          {idea && (
            <button
              type="button"
              onClick={() => setIdea('')}
              aria-label="Clear rough idea"
              className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[32px] md:min-h-[32px] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <button
          type="submit"
          data-testid="explore-idea-submit-btn"
          disabled={!idea.trim()}
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] disabled:opacity-45 disabled:hover:bg-[#ffffff] text-[#08090a] text-xs sm:text-[13px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Match Hooks</span>
        </button>
      </form>

      {showExampleChips && (
        <div
          data-testid="explore-idea-example-chips"
          className="flex flex-wrap items-center gap-1.5 min-w-0"
        >
          <span className="text-[11px] text-[#8a8f98] mr-0.5 shrink-0">Try:</span>
          {exampleChips.map((chip, idx) => (
            <button
              key={chip}
              type="button"
              data-testid={`explore-idea-chip-${idx}`}
              onClick={() => handleChipClick(chip)}
              className="inline-flex items-center min-h-[44px] md:min-h-[30px] px-3 py-1 rounded-full bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.2] text-xs md:text-[11.5px] text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer text-left max-w-full"
            >
              <span className="truncate">{chip}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
