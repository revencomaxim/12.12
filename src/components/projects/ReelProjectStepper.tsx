import React from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import type { ProjectStageStatus, ReelProjectStage } from '../../utils/reelProjectStages';

export interface ReelProjectStepperProps {
  projectTitle: string;
  activeStage: ReelProjectStage;
  stageStatuses: Record<ReelProjectStage, ProjectStageStatus>;
  onSelectStage: (stage: ReelProjectStage) => void;
  onBackToAllDrafts: () => void;
}

const STAGE_ITEMS: ReadonlyArray<{
  id: ReelProjectStage;
  stepNum: number;
  label: string;
  optionalDesktop?: boolean;
}> = [
  { id: 'idea', stepNum: 1, label: 'Idea' },
  { id: 'script', stepNum: 2, label: 'Script' },
  { id: 'shots', stepNum: 3, label: 'Shots' },
  { id: 'edit', stepNum: 4, label: 'Edit', optionalDesktop: true },
];

export const ReelProjectStepper: React.FC<ReelProjectStepperProps> = ({
  projectTitle,
  activeStage,
  stageStatuses,
  onSelectStage,
  onBackToAllDrafts,
}) => {
  return (
    <div
      data-testid="reel-project-stepper"
      className="sticky top-0 z-20 w-full bg-[#08090a]/90 backdrop-blur-md border-b border-white/[0.08]"
    >
      <div className="max-w-[1440px] mx-auto px-2.5 sm:px-5 min-h-[48px] md:min-h-[52px] py-1 flex items-center justify-between gap-2 min-w-0">
        {/* Left: Back to All Drafts + Truncated Project Title */}
        <div className="flex items-center gap-2 min-w-0 shrink">
          <button
            type="button"
            data-testid="project-stepper-back-btn"
            onClick={onBackToAllDrafts}
            className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[34px] px-2.5 rounded-lg bg-[#111215] hover:bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" aria-hidden="true" />
            <span>All Drafts</span>
          </button>
          <span
            data-testid="project-stepper-title"
            title={projectTitle}
            className="hidden sm:inline-block text-xs font-medium text-[#8a8f98] truncate max-w-[160px] lg:max-w-[260px]"
          >
            {projectTitle || 'Untitled Reel'}
          </span>
        </div>

        {/* Center/Right: 4 Non-Linear Stage Pills */}
        <nav
          aria-label="Reel project stages"
          className="flex items-center gap-1 overflow-x-auto scrollbar-none max-w-full py-0.5"
        >
          {STAGE_ITEMS.map((item) => {
            const isActive = activeStage === item.id;
            const status = stageStatuses[item.id];
            const isComplete = !isActive && status === 'complete';
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'step' : undefined}
                data-testid={`project-stage-pill-${item.id}`}
                data-stage-status={isActive ? 'active' : status}
                onClick={() => onSelectStage(item.id)}
                className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-2.5 md:px-3 rounded-lg text-xs whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#191a1f] border-white/[0.16] text-[#f7f8f8] font-semibold'
                    : 'bg-transparent border-transparent text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#111215]'
                }`}
              >
                {isComplete ? (
                  <span
                    aria-hidden="true"
                    className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#22c55e]/15 text-[#22c55e] shrink-0"
                  >
                    <Check className="w-2.5 h-2.5" strokeWidth={3} />
                  </span>
                ) : (
                  <span
                    className={`font-mono text-[10.5px] tabular-nums ${
                      isActive ? 'text-[#f7f8f8]' : 'text-[#8a8f98]'
                    }`}
                  >
                    {item.stepNum}.
                  </span>
                )}
                <span>{item.label}</span>
                {item.optionalDesktop && (
                  <span className="hidden lg:inline text-[10px] font-normal text-[#8a8f98]">
                    Optional
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
