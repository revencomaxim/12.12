import React, { useState } from 'react';
import { Check, Lock, Pin, Sparkles } from 'lucide-react';
import type { AgentScriptFormat } from '../types/script';
import {
  AGENT_SCRIPT_FORMAT_LABELS,
  ALL_AGENT_SCRIPT_FORMATS,
  type ApprovedStrategyBrief,
  type BrainstormBriefCardData,
} from '../utils/agentScriptPipelineUtils';

interface BrainstormBriefCardProps {
  brief: BrainstormBriefCardData;
  isLocked?: boolean;
  isSending?: boolean;
  onLockAndWrite: (approvedBrief: ApprovedStrategyBrief) => void;
  onDropBriefToBoard?: (approvedBrief: ApprovedStrategyBrief) => void;
}

export const BrainstormBriefCard: React.FC<BrainstormBriefCardProps> = ({
  brief,
  isLocked = false,
  isSending = false,
  onLockAndWrite,
  onDropBriefToBoard,
}) => {
  const [coreAngle, setCoreAngle] = useState<string>(brief.q1SuggestedAngles[0] || '');
  const [viewerHookPayoff, setViewerHookPayoff] = useState<string>(brief.q2SuggestedHook || '');
  const [deliveryFormat, setDeliveryFormat] = useState<AgentScriptFormat>(
    brief.q3RecommendedFormat || 'talking_head'
  );
  const [proofAndEnding, setProofAndEnding] = useState<string>(brief.q4SuggestedProofEnding || '');
  const [dropped, setDropped] = useState(false);

  const buildApprovedBrief = (): ApprovedStrategyBrief => ({
    ideaSummary: brief.ideaSummary,
    coreAngle: coreAngle.trim() || brief.q1SuggestedAngles[0] || brief.ideaSummary,
    viewerHookPayoff: viewerHookPayoff.trim() || brief.q2SuggestedHook || 'Direct curiosity hook in first 2 seconds',
    deliveryFormat,
    proofAndEnding: proofAndEnding.trim() || brief.q4SuggestedProofEnding || 'Specific real-world example + sharp CTA',
    lockedAt: new Date().toISOString(),
  });

  const handleLockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSending) return;
    onLockAndWrite(buildApprovedBrief());
  };

  const handleDropToBoard = () => {
    if (!onDropBriefToBoard) return;
    onDropBriefToBoard(buildApprovedBrief());
    setDropped(true);
    window.setTimeout(() => setDropped(false), 2200);
  };

  return (
    <form
      onSubmit={handleLockSubmit}
      data-testid="brainstorm-brief-card"
      className="mt-2.5 rounded-xl border border-[#222B35] bg-[#0F141A] overflow-hidden shadow-[0_8px_28px_rgba(0,0,0,0.45)]"
    >
      {/* Top Header */}
      <div className="px-3.5 py-2.5 border-b border-[#222B35] bg-[#13181E] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#E89D3C]/15 border border-[#E89D3C]/35 text-[#E89D3C] shrink-0">
            <Sparkles className="w-3 h-3" />
          </span>
          <span className="font-display text-[13px] tracking-[0.08em] uppercase text-[#F4F6F8] font-semibold truncate">
            Strategy Brief · 4 Questions
          </span>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.06em] px-2 py-0.5 rounded bg-[#123138]/80 border border-[#38B27A]/35 text-[#38B27A] shrink-0">
          {isLocked ? 'Locked' : 'Brand DNA Active'}
        </span>
      </div>

      <div className="p-3.5 space-y-3.5">
        {/* Q1: Core Angle / Contrarian Truth */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[10px] text-[#E89D3C] font-semibold">01</span>
            <label className="font-display text-[12px] uppercase tracking-[0.06em] text-[#D7DFE7] font-semibold">
              Core Angle / Contrarian Truth
            </label>
          </div>
          <p className="text-[11.5px] leading-snug text-[#94A3B8]">{brief.q1AngleQuestion}</p>
          {brief.q1SuggestedAngles.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {brief.q1SuggestedAngles.map((angle, idx) => {
                const isActive = coreAngle.trim() === angle.trim();
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={isLocked}
                    onClick={() => setCoreAngle(angle)}
                    className={`text-left text-[11px] leading-snug px-2.5 py-1.5 rounded-lg border transition-colors ${
                      isActive
                        ? 'bg-[#123138] border-[#E89D3C]/65 text-[#F4F6F8]'
                        : 'bg-[#13181E] border-[#222B35] text-[#CBD5E1] hover:border-[#3A4754] hover:text-white'
                    } disabled:opacity-60`}
                  >
                    {angle}
                  </button>
                );
              })}
            </div>
          )}
          <input
            type="text"
            value={coreAngle}
            disabled={isLocked}
            onChange={(e) => setCoreAngle(e.target.value)}
            placeholder="Type your exact angle or edit a suggestion above..."
            aria-label="Core Angle or Contrarian Truth"
            className="w-full rounded-lg border border-[#222B35] bg-[#0B0E11] px-2.5 py-1.5 text-[12px] text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#E89D3C]/60 disabled:opacity-60"
          />
        </div>

        {/* Q2: Viewer Hook & 2-Second Payoff */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[10px] text-[#E89D3C] font-semibold">02</span>
            <label className="font-display text-[12px] uppercase tracking-[0.06em] text-[#D7DFE7] font-semibold">
              Viewer Hook &amp; 2-Second Payoff
            </label>
          </div>
          <p className="text-[11.5px] leading-snug text-[#94A3B8]">{brief.q2HookQuestion}</p>
          <input
            type="text"
            value={viewerHookPayoff}
            disabled={isLocked}
            onChange={(e) => setViewerHookPayoff(e.target.value)}
            placeholder="Opening line + immediate 2s payoff..."
            aria-label="Viewer Hook and 2-Second Payoff"
            className="w-full rounded-lg border border-[#222B35] bg-[#0B0E11] px-2.5 py-1.5 text-[12px] text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#E89D3C]/60 disabled:opacity-60"
          />
        </div>

        {/* Q3: Delivery Format (4-Pill Selector) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] text-[#E89D3C] font-semibold">03</span>
              <span className="font-display text-[12px] uppercase tracking-[0.06em] text-[#D7DFE7] font-semibold">
                Delivery Format
              </span>
            </div>
            <span className="font-mono text-[10px] text-[#38B27A]">
              Recommended: {AGENT_SCRIPT_FORMAT_LABELS[brief.q3RecommendedFormat].shortLabel}
            </span>
          </div>
          <p className="text-[11.5px] leading-snug text-[#94A3B8]">{brief.q3FormatReason}</p>
          <div className="grid grid-cols-2 gap-1.5 pt-0.5" role="radiogroup" aria-label="Delivery Format">
            {ALL_AGENT_SCRIPT_FORMATS.map((fmt) => {
              const selected = deliveryFormat === fmt;
              const isRec = brief.q3RecommendedFormat === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={isLocked}
                  onClick={() => setDeliveryFormat(fmt)}
                  data-testid={`brief-format-pill-${fmt}`}
                  className={`flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg border text-left transition-all ${
                    selected
                      ? 'bg-[#E89D3C]/16 border-[#E89D3C] text-[#FFF7EA]'
                      : 'bg-[#13181E] border-[#222B35] text-[#CBD5E1] hover:border-[#3A4754]'
                  } disabled:opacity-60`}
                >
                  <span className="text-[11.5px] font-medium truncate">
                    {AGENT_SCRIPT_FORMAT_LABELS[fmt].label}
                  </span>
                  {isRec && (
                    <span className="font-mono text-[9px] uppercase px-1.5 py-0.5 rounded bg-[#123138] text-[#38B27A] shrink-0">
                      Best
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Q4: Proof & Ending */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[10px] text-[#E89D3C] font-semibold">04</span>
            <label className="font-display text-[12px] uppercase tracking-[0.06em] text-[#D7DFE7] font-semibold">
              Proof &amp; Ending
            </label>
          </div>
          <p className="text-[11.5px] leading-snug text-[#94A3B8]">{brief.q4ProofEndingQuestion}</p>
          <input
            type="text"
            value={proofAndEnding}
            disabled={isLocked}
            onChange={(e) => setProofAndEnding(e.target.value)}
            placeholder="Visual proof, real story beat, and closing CTA..."
            aria-label="Proof and Ending"
            className="w-full rounded-lg border border-[#222B35] bg-[#0B0E11] px-2.5 py-1.5 text-[12px] text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#E89D3C]/60 disabled:opacity-60"
          />
        </div>
      </div>

      {/* Footer Actions */}
      <div className="px-3.5 py-2.5 border-t border-[#222B35] bg-[#13181E] flex flex-wrap items-center justify-between gap-2">
        {onDropBriefToBoard ? (
          <button
            type="button"
            onClick={handleDropToBoard}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#222B35] bg-[#0B0E11] hover:border-[#3A4754] text-[11px] font-medium text-[#CBD5E1] hover:text-white transition-colors"
          >
            {dropped ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#38B27A]" />
                Dropped to Board
              </>
            ) : (
              <>
                <Pin className="w-3.5 h-3.5 text-[#94A3B8]" />
                + Drop Brief to Board
              </>
            )}
          </button>
        ) : (
          <span />
        )}

        <button
          type="submit"
          disabled={isLocked || isSending}
          data-testid="lock-brief-write-script-btn"
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11.5px] font-semibold transition-all ${
            isLocked
              ? 'bg-[#123138] border border-[#38B27A]/45 text-[#38B27A] cursor-default'
              : 'bg-[#E89D3C] hover:bg-[#F2AA4C] text-[#0B0E11] shadow-sm active:scale-[0.98]'
          } disabled:opacity-70`}
        >
          <Lock className="w-3.5 h-3.5" />
          {isLocked ? 'Brief Locked' : isSending ? 'Writing Script...' : 'Lock Brief & Write Script'}
        </button>
      </div>
    </form>
  );
};
