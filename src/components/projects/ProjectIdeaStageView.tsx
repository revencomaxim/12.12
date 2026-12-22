import React from 'react';
import { ArrowRight, ExternalLink, Sparkles } from 'lucide-react';
import type { ScriptBlueprint } from '../../types/script';

export interface ProjectIdeaStageViewProps {
  script: ScriptBlueprint;
  onRefineAngle: () => void;
  onContinueToScript: () => void;
  onUpdateGoal?: (nextGoal: string) => void;
}

export const ProjectIdeaStageView: React.FC<ProjectIdeaStageViewProps> = ({
  script,
  onRefineAngle,
  onContinueToScript,
  onUpdateGoal,
}) => {
  const refReel = script.creativeBrief?.referenceReel;
  const rawSubject = script.creativeBrief?.answers?.subject;
  const briefTopic =
    (Array.isArray(rawSubject) ? rawSubject.join(', ') : rawSubject)?.trim() ||
    script.creativeBrief?.selectedConcept?.title?.trim() ||
    script.title;
  const rawHookAngle = script.creativeBrief?.answers?.hook_angle;
  const hookAngle =
    (Array.isArray(rawHookAngle) ? rawHookAngle.join(' ') : rawHookAngle)?.trim() ||
    script.creativeBrief?.selectedConcept?.openingHook?.trim() ||
    script.timeline?.[0]?.spokenScript?.trim() ||
    '';
  const whyItWorked =
    script.creativeBrief?.selectedConcept?.whyItWorks?.trim() ||
    script.creativeBrief?.whyItFitsYourDna?.trim() ||
    script.subtitle?.trim() ||
    'Proven outlier rhythm matched to your creator style.';

  return (
    <section
      data-testid="project-idea-stage-view"
      aria-label="Project Idea and Angle"
      className="w-full max-w-3xl mx-auto px-3 sm:px-5 py-5 sm:py-8 space-y-5 overflow-x-clip"
    >
      {/* Header */}
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.14em] text-[#8a8f98]">
          <span>Stage 1 of 4</span>
          <span aria-hidden="true">·</span>
          <span>Idea &amp; Angle</span>
        </div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#f7f8f8]">
          {script.title || 'Untitled Reel'}
        </h1>
        <p className="text-sm text-[#8a8f98] leading-relaxed">
          Review the reference structure and core angle before moving into your spoken script.
        </p>
      </div>

      {/* Linked Source Outlier / Topic Summary */}
      <div className="rounded-2xl bg-[#111215] border border-white/[0.09] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
              {refReel ? 'Linked Viral Structure' : 'Core Topic'}
            </div>
            <div className="text-sm font-semibold text-[#f7f8f8] truncate">
              {refReel?.creatorHandle
                ? `@${refReel.creatorHandle.replace(/^@/, '')}`
                : briefTopic || 'Original Concept'}
            </div>
          </div>

          {refReel?.outlierMultiplier && refReel.outlierMultiplier > 0 && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#22c55e]/12 border border-[#22c55e]/30 font-mono text-[11px] font-semibold text-[#22c55e] tabular-nums">
              {Number(refReel.outlierMultiplier).toFixed(1)}x outlier
            </span>
          )}
        </div>

        <p className="text-sm text-[#d0d6e0] leading-relaxed">{whyItWorked}</p>

        {refReel?.url && (
          <a
            href={refReel.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] transition-colors"
          >
            <span>Open original reference</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        )}
      </div>

      {/* Angle & Opening Hook Card */}
      <div className="rounded-2xl bg-[#111215] border border-white/[0.09] p-4 sm:p-5 space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="idea-stage-goal-input"
            className="block text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]"
          >
            Core Angle / Goal
          </label>
          <textarea
            id="idea-stage-goal-input"
            data-testid="idea-stage-goal-textarea"
            rows={2}
            value={script.goal || ''}
            onChange={(e) => onUpdateGoal?.(e.target.value)}
            placeholder="What is the 1-sentence takeaway or twist for this Reel?"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#191a1f] border border-white/[0.1] focus:border-[#7c3aed]/70 focus:outline-none text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98]/70 leading-relaxed"
          />
        </div>

        {hookAngle && (
          <div className="rounded-xl bg-[#08090a] border border-white/[0.08] px-3.5 py-3 space-y-1">
            <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#8a8f98]">
              Opening Hook Line
            </div>
            <p className="text-sm text-[#f7f8f8] leading-relaxed">&ldquo;{hookAngle}&rdquo;</p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-white/[0.08]">
          <button
            type="button"
            data-testid="idea-stage-refine-angle-btn"
            onClick={onRefineAngle}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#191a1f] hover:border-white/[0.18] border border-white/[0.1] text-xs font-semibold text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#c4b5fd]" aria-hidden="true" />
            <span>Refine Angle</span>
          </button>

          <button
            type="button"
            data-testid="idea-stage-continue-script-btn"
            onClick={onContinueToScript}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>Continue to Script</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
};
