import React, { useEffect, useState } from 'react';
import { Check, Flame, Loader2, Sparkles, TrendingDown, TrendingUp, X } from 'lucide-react';
import type { PerformanceOutcome, ScriptBlueprint, ScriptPerformanceLog } from '../types/script';
import { OverlayPortal } from './OverlayPortal';
import { LAYER_CLASS } from '../utils/layerScale';
import { aiFetch } from '../utils/aiClientUtils';
import { emitEcosystemEvent } from '../utils/ecosystemBus';

export interface PostPublishCheckinModalProps {
  script: ScriptBlueprint | null;
  profileId?: string;
  onClose: () => void;
  onSaved: (script: ScriptBlueprint, log: ScriptPerformanceLog, takeaway: string) => void;
}

const OUTCOME_OPTIONS: ReadonlyArray<{
  id: Exclude<PerformanceOutcome, 'untested'>;
  label: string;
  hint: string;
  icon: typeof Flame;
  activeClass: string;
}> = [
  {
    id: 'banger',
    label: 'Breakout',
    hint: 'Outperformed your usual views or saves',
    icon: Flame,
    activeClass: 'bg-emerald-500/15 border-emerald-400 text-emerald-200',
  },
  {
    id: 'solid',
    label: 'Solid',
    hint: 'Hit normal baseline performance',
    icon: TrendingUp,
    activeClass: 'bg-amber-500/15 border-[#E89D3C] text-[#FDE3C2]',
  },
  {
    id: 'flop',
    label: 'Underperformed',
    hint: 'Hook or pacing dropped off early',
    icon: TrendingDown,
    activeClass: 'bg-rose-500/15 border-rose-400 text-rose-200',
  },
];

export const PostPublishCheckinModal: React.FC<PostPublishCheckinModalProps> = ({
  script,
  profileId,
  onClose,
  onSaved,
}) => {
  const existing = script?.performanceLog;
  const initialOutcome: Exclude<PerformanceOutcome, 'untested'> =
    existing?.outcome === 'banger' || existing?.outcome === 'solid' || existing?.outcome === 'flop'
      ? existing.outcome
      : 'solid';

  const [outcome, setOutcome] = useState<Exclude<PerformanceOutcome, 'untested'>>(initialOutcome);
  const [viewsInput, setViewsInput] = useState(
    typeof existing?.views === 'number' && existing.views > 0 ? String(existing.views) : ''
  );
  const [followersInput, setFollowersInput] = useState(
    typeof existing?.followersGained === 'number' && existing.followersGained > 0
      ? String(existing.followersGained)
      : ''
  );
  const [lesson, setLesson] = useState(existing?.lesson || '');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [learnedTakeaway, setLearnedTakeaway] = useState<string | null>(null);

  useEffect(() => {
    if (!script) return;
    const prev = script.performanceLog;
    setOutcome(
      prev?.outcome === 'banger' || prev?.outcome === 'solid' || prev?.outcome === 'flop'
        ? prev.outcome
        : 'solid'
    );
    setViewsInput(typeof prev?.views === 'number' && prev.views > 0 ? String(prev.views) : '');
    setFollowersInput(
      typeof prev?.followersGained === 'number' && prev.followersGained > 0
        ? String(prev.followersGained)
        : ''
    );
    setLesson(prev?.lesson || '');
    setErrorMessage(null);
    setLearnedTakeaway(null);
  }, [script?.id]);

  useEffect(() => {
    if (!script) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [script, onClose]);

  if (!script) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    setErrorMessage(null);

    const parsedViews = viewsInput.trim() ? Number(viewsInput.replace(/[,_\s]+/g, '')) : undefined;
    const parsedFollowers = followersInput.trim()
      ? Number(followersInput.replace(/[,_\s]+/g, ''))
      : undefined;

    const firstBeat = script.timeline?.[0];
    const hookText =
      firstBeat?.spokenScript || firstBeat?.voiceover || firstBeat?.onScreenText || script.title;
    const scriptText = (script.timeline || [])
      .map((b) => b.spokenScript || b.voiceover || b.onScreenText || b.visualCue)
      .filter(Boolean)
      .join('\n');

    try {
      const res = await aiFetch('/api/scripts/performance-checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scriptId: script.id,
          scriptTitle: script.title,
          hookText,
          scriptText,
          profileId: profileId || 'profile-primary',
          outcome,
          views: Number.isFinite(parsedViews) ? parsedViews : undefined,
          followersGained: Number.isFinite(parsedFollowers) ? parsedFollowers : undefined,
          lesson: lesson.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        performanceLog?: ScriptPerformanceLog;
        voiceDnaTakeaway?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not log results right now.');
      }

      const savedLog: ScriptPerformanceLog = data.performanceLog || {
        outcome,
        ...(Number.isFinite(parsedViews) ? { views: Math.round(parsedViews!) } : {}),
        ...(Number.isFinite(parsedFollowers)
          ? { followersGained: Math.round(parsedFollowers!) }
          : {}),
        lesson: lesson.trim(),
        loggedAt: new Date().toISOString(),
      };
      const takeaway =
        data.voiceDnaTakeaway ||
        'Saved to your performance history and synced to Creator Voice DNA.';

      setLearnedTakeaway(takeaway);
      onSaved(script, savedLog, takeaway);
      emitEcosystemEvent('scripts:updated', {
        source: 'post-publish-checkin',
        scriptId: script.id,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not save check-in.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <OverlayPortal overlayId="post-publish-checkin-modal">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Post-publish 10-second check-in"
        data-testid="post-publish-checkin-modal"
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4`}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-[#10141A] border border-white/[0.12] shadow-2xl overflow-hidden">
          <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-white/[0.08]">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.08em] text-[#E89D3C]">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>10-Second Post-Publish Check-In</span>
              </div>
              <h2 className="text-base font-semibold text-[#F8FAFC] truncate mt-0.5">
                {script.title || 'Untitled Script'}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] -mr-2 rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/[0.06] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
            {/* 1. One-tap Outcome */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#CBD5E1]">
                How did this video perform?
              </span>
              <div className="grid grid-cols-3 gap-2">
                {OUTCOME_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = outcome === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`checkin-outcome-${opt.id}`}
                      aria-pressed={active}
                      onClick={() => setOutcome(opt.id)}
                      className={`min-h-[56px] p-2.5 rounded-xl border text-left transition-colors cursor-pointer flex flex-col gap-1 ${
                        active
                          ? opt.activeClass
                          : 'bg-[#0B0E11] border-white/[0.08] text-[#A1A1AA] hover:border-white/[0.2] hover:text-white'
                      }`}
                    >
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
                        <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{opt.label}</span>
                      </div>
                      <span className="text-[10.5px] leading-snug opacity-80 line-clamp-2">
                        {opt.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Optional Quick Metrics */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="checkin-views" className="block text-xs font-medium text-[#CBD5E1]">
                  Views <span className="text-[#64748B]">(optional)</span>
                </label>
                <input
                  id="checkin-views"
                  data-testid="checkin-views-input"
                  type="text"
                  inputMode="numeric"
                  value={viewsInput}
                  onChange={(e) => setViewsInput(e.target.value)}
                  placeholder="e.g. 42000"
                  className="w-full min-h-[44px] rounded-xl bg-[#0B0E11] border border-white/[0.1] focus:border-[#E89D3C] px-3 text-sm font-mono tabular-nums text-white placeholder-[#52606D] outline-none"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="checkin-followers"
                  className="block text-xs font-medium text-[#CBD5E1]"
                >
                  New Followers <span className="text-[#64748B]">(optional)</span>
                </label>
                <input
                  id="checkin-followers"
                  data-testid="checkin-followers-input"
                  type="text"
                  inputMode="numeric"
                  value={followersInput}
                  onChange={(e) => setFollowersInput(e.target.value)}
                  placeholder="e.g. 180"
                  className="w-full min-h-[44px] rounded-xl bg-[#0B0E11] border border-white/[0.1] focus:border-[#E89D3C] px-3 text-sm font-mono tabular-nums text-white placeholder-[#52606D] outline-none"
                />
              </div>
            </div>

            {/* 3. One-Line Lesson for Voice DNA */}
            <div className="space-y-1">
              <label htmlFor="checkin-lesson" className="block text-xs font-medium text-[#CBD5E1]">
                What worked or fell flat? <span className="text-[#64748B]">(trains Voice DNA)</span>
              </label>
              <input
                id="checkin-lesson"
                data-testid="checkin-lesson-input"
                type="text"
                value={lesson}
                onChange={(e) => setLesson(e.target.value)}
                placeholder="e.g. Direct 2-second contrarian hook doubled saves"
                className="w-full min-h-[44px] rounded-xl bg-[#0B0E11] border border-white/[0.1] focus:border-[#E89D3C] px-3 text-sm text-white placeholder-[#52606D] outline-none"
              />
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {errorMessage}
              </div>
            )}

            {learnedTakeaway && (
              <div
                data-testid="checkin-learned-banner"
                className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2.5 space-y-1"
              >
                <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-emerald-300">
                  <Check className="w-3.5 h-3.5" />
                  <span>Voice DNA Updated</span>
                </div>
                <p className="text-xs text-[#E2E8F0] leading-relaxed">{learnedTakeaway}</p>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl border border-white/[0.1] text-xs font-medium text-[#CBD5E1] hover:text-white hover:bg-white/[0.05] cursor-pointer"
              >
                {learnedTakeaway ? 'Done' : 'Cancel'}
              </button>
              {!learnedTakeaway && (
                <button
                  type="submit"
                  data-testid="checkin-submit-btn"
                  disabled={isSaving}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#E89D3C] hover:bg-[#F3AC4D] text-[#0B0E11] text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{isSaving ? 'Training Voice DNA...' : 'Save & Train Voice DNA'}</span>
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </OverlayPortal>
  );
};
