import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { OverlayPortal } from './OverlayPortal';
import { MobileSheet } from './layout/MobileSheet';
import { LAYER_CLASS } from '../utils/layerScale';
import type { SpokenCraftLintResult } from '../utils/spokenCraftLinter';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export type PreFlightAxisKey =
  | 'hookScrollStop'
  | 'bridgeHandshake3to7s'
  | 'causalSpineAndPacing'
  | 'psychLeverageAndFunnelFit'
  | 'spokenCraftAndAntiSlop'
  | 'multimodalVisualSynergy'
  | 'payoffLoopAndCta';

export type PreFlightStance =
  | 'HARD_DISAGREE'
  | 'TARGETED_SHARPENING'
  | 'STRONG_AGREE_STOP_EDITING';

export interface PreFlightAuditResponse {
  ok: true;
  mode?: 'spoken' | 'visual_montage';
  shotCount?: number;
  scores: Record<PreFlightAxisKey, number>;
  rationales: Record<PreFlightAxisKey, string>;
  rawWeightedScore: number;
  finalScore: number;
  vetoes: string[];
  antiBusyworkTriggered?: boolean;
  stance: PreFlightStance;
  weakestAxes?: PreFlightAxisKey[];
  strongestAxis?: PreFlightAxisKey;
  lintSummary: string;
  lintResult: SpokenCraftLintResult;
  failureRiskMap: Array<{
    timestamp: string;
    issue: string;
    severity: 'critical' | 'warning';
  }>;
  viralUpsideDrivers: string[];
  minimumViableFix: string;
  modelUsed?: string;
  latencyMs?: number;
}

const AXIS_DISPLAY_ROWS: ReadonlyArray<{ key: PreFlightAxisKey; labelKey: string }> = [
  { key: 'hookScrollStop', labelKey: 'studio:preflight.axes.hookScrollStop' },
  { key: 'bridgeHandshake3to7s', labelKey: 'studio:preflight.axes.bridgeHandshake3to7s' },
  { key: 'causalSpineAndPacing', labelKey: 'studio:preflight.axes.causalSpineAndPacing' },
  { key: 'psychLeverageAndFunnelFit', labelKey: 'studio:preflight.axes.psychLeverageAndFunnelFit' },
  { key: 'spokenCraftAndAntiSlop', labelKey: 'studio:preflight.axes.spokenCraftAndAntiSlop' },
  { key: 'multimodalVisualSynergy', labelKey: 'studio:preflight.axes.multimodalVisualSynergy' },
  { key: 'payoffLoopAndCta', labelKey: 'studio:preflight.axes.payoffLoopAndCta' },
];

export interface ScriptPreFlightDrawerProps {
  open: boolean;
  isMobileViewport: boolean;
  scriptTitle: string;
  isLoading: boolean;
  errorMessage: string | null;
  liveLint: SpokenCraftLintResult | null;
  verdict: PreFlightAuditResponse | null;
  onClose: () => void;
  onRerun: () => void;
  onDiscussWithAiAgent: (verdict: PreFlightAuditResponse) => void;
  onOpenTeleprompter: () => void;
}

function getStanceMeta(
  stance: PreFlightStance,
  t: (key: string, params?: Record<string, string | number>, fallback?: string) => string
): {
  label: string;
  badgeClass: string;
  scoreClass: string;
} {
  if (stance === 'HARD_DISAGREE') {
    return {
      label: t('studio:preflight.stance.HARD_DISAGREE'),
      badgeClass: 'border-rose-400/30 bg-rose-500/10 text-rose-300',
      scoreClass: 'text-rose-300',
    };
  }
  if (stance === 'STRONG_AGREE_STOP_EDITING') {
    return {
      label: t('studio:preflight.stance.STRONG_AGREE_STOP_EDITING'),
      badgeClass: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300',
      scoreClass: 'text-emerald-300',
    };
  }
  return {
    label: t('studio:preflight.stance.TARGETED_SHARPENING'),
    badgeClass: 'border-sky-400/30 bg-sky-500/10 text-sky-300',
    scoreClass: 'text-sky-300',
  };
}

function getAxisScoreColor(score: number): string {
  if (score >= 8) return 'text-emerald-300';
  if (score >= 6) return 'text-sky-300';
  return 'text-rose-300';
}

export const ScriptPreFlightDrawer: React.FC<ScriptPreFlightDrawerProps> = ({
  open,
  isMobileViewport,
  scriptTitle,
  isLoading,
  errorMessage,
  liveLint,
  verdict,
  onClose,
  onRerun,
  onDiscussWithAiAgent,
  onOpenTeleprompter,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();

  if (!open) return null;

  const activeLint = verdict?.lintResult ?? liveLint;
  const stanceMeta = verdict ? getStanceMeta(verdict.stance, t) : null;

  const content = (
    <div data-testid="preflight-drawer-body" className="space-y-4">
      {isLoading && (
        <div
          data-testid="preflight-loading-state"
          className="rounded-xl bg-[#111215] border border-white/[0.09] p-5 flex items-center gap-3"
        >
          <Loader2 className="w-4 h-4 animate-spin text-sky-400 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#f7f8f8]">
              {t('studio:preflight.loadingTitle')}
            </p>
            <p className="text-[11px] text-[#8a8f98] mt-0.5">
              {t('studio:preflight.loadingSubtitle')}
            </p>
          </div>
        </div>
      )}

      {!isLoading && errorMessage && (
        <div
          data-testid="preflight-error-state"
          className="rounded-xl bg-rose-500/10 border border-rose-400/30 p-4 space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-rose-200">
                {t('studio:preflight.errorTitle')}
              </p>
              <p className="text-xs text-rose-200/80 mt-0.5">{errorMessage}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRerun}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold cursor-pointer transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            {t('studio:preflight.retryCheck')}
          </button>
        </div>
      )}

      {/* Header Verdict Strip */}
      {!isLoading && verdict && stanceMeta && (
        <>
          <section
            data-testid="preflight-verdict-header"
            className="rounded-xl bg-[#111215] border border-white/[0.09] p-4 space-y-3.5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1.5">
                <span
                  data-testid="preflight-stance-pill"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${stanceMeta.badgeClass}`}
                >
                  {verdict.stance === 'HARD_DISAGREE' ? (
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : verdict.stance === 'STRONG_AGREE_STOP_EDITING' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  {stanceMeta.label}
                </span>
                <p className="text-[11px] text-[#8a8f98] line-clamp-2">
                  {scriptTitle || t('studio:common.untitledScript')}
                </p>
              </div>
              <div className="text-right shrink-0">
                <div
                  data-testid="preflight-final-score"
                  className={`text-2xl font-mono font-bold tabular-nums leading-none ${stanceMeta.scoreClass}`}
                >
                  {verdict.finalScore.toFixed(1)}
                  <span className="text-xs font-normal text-[#8a8f98]"> / 10</span>
                </div>
                {verdict.rawWeightedScore !== verdict.finalScore && (
                  <p className="text-[10px] font-mono text-[#8a8f98] mt-1 tabular-nums">
                    {t('studio:preflight.rawScoreCapped', {
                      score: verdict.rawWeightedScore.toFixed(2),
                    })}
                  </p>
                )}
              </div>
            </div>

            {/* Hard Bottleneck Veto Badges */}
            {verdict.vetoes.length > 0 && (
              <div className="flex flex-wrap gap-1.5" data-testid="preflight-veto-list">
                {verdict.vetoes.map((veto) => (
                  <span
                    key={veto}
                    data-testid="preflight-veto-badge"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-rose-400/30 bg-rose-500/10 text-[11px] font-mono text-rose-300"
                  >
                    <ShieldAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
                    {veto}
                  </span>
                ))}
              </div>
            )}

            {/* Deterministic Spoken Craft / Visual Montage Stats Strip */}
            {verdict.mode === 'visual_montage' ? (
              <div
                data-testid="preflight-visual-montage-strip"
                className="grid grid-cols-3 gap-2 pt-2.5 border-t border-white/[0.08]"
              >
                <div className="rounded-lg bg-[#08090a] border border-white/[0.08] p-2 min-w-0">
                  <div className="text-[10px] font-mono uppercase text-[#8a8f98]">
                    {t('studio:preflight.modeLabel')}
                  </div>
                  <div className="text-xs font-mono font-semibold text-sky-300 mt-0.5">
                    {t('studio:preflight.modeVisualMontage')}
                  </div>
                </div>
                <div className="rounded-lg bg-[#08090a] border border-white/[0.08] p-2 min-w-0">
                  <div className="text-[10px] font-mono uppercase text-[#8a8f98]">
                    {t('studio:preflight.shotsLabel')}
                  </div>
                  <div className="text-xs font-mono font-semibold text-[#f7f8f8] tabular-nums mt-0.5">
                    {verdict.shotCount ?? '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#08090a] border border-white/[0.08] p-2 min-w-0">
                  <div className="text-[10px] font-mono uppercase text-[#8a8f98]">
                    {t('studio:preflight.audioLabel')}
                  </div>
                  <div className="text-xs font-mono font-semibold text-emerald-300 mt-0.5">
                    {t('studio:preflight.audioValue')}
                  </div>
                </div>
              </div>
            ) : activeLint ? (
              <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-white/[0.08]">
                <div className="rounded-lg bg-[#08090a] border border-white/[0.08] p-2 min-w-0">
                  <div className="text-[10px] font-mono uppercase text-[#8a8f98]">
                    {t('studio:preflight.wordBudgetLabel')}
                  </div>
                  <div className="text-xs font-mono font-semibold text-[#f7f8f8] tabular-nums mt-0.5">
                    {activeLint.targetWordBudget !== null
                      ? `${activeLint.wordCount}/${activeLint.targetWordBudget}w`
                      : `${activeLint.wordCount}w`}
                  </div>
                </div>
                <div className="rounded-lg bg-[#08090a] border border-white/[0.08] p-2 min-w-0">
                  <div className="text-[10px] font-mono uppercase text-[#8a8f98]">
                    {t('studio:preflight.burstinessLabel')}
                  </div>
                  <div
                    className={`text-xs font-mono font-semibold tabular-nums mt-0.5 ${
                      activeLint.metronomicCadence ? 'text-sky-300' : 'text-emerald-300'
                    }`}
                  >
                    {activeLint.burstinessCv.toFixed(2)}
                    {activeLint.metronomicCadence
                      ? t('studio:preflight.burstinessFlatSuffix')
                      : ''}
                  </div>
                </div>
                <div className="rounded-lg bg-[#08090a] border border-white/[0.08] p-2 min-w-0">
                  <div className="text-[10px] font-mono uppercase text-[#8a8f98]">
                    {t('studio:preflight.aiSlopLabel')}
                  </div>
                  <div
                    className={`text-xs font-mono font-semibold tabular-nums mt-0.5 ${
                      activeLint.hasTier1Slop
                        ? 'text-rose-300'
                        : activeLint.hasTier2ClusterFlag
                          ? 'text-sky-300'
                          : 'text-emerald-300'
                    }`}
                  >
                    T1:{activeLint.tier1Hits.length} · T2:{activeLint.tier2Hits.length}
                  </div>
                </div>
              </div>
            ) : null}

            {/* 7-Axis Compact Breakdown */}
            <div className="pt-2.5 border-t border-white/[0.08] space-y-2">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#8a8f98]">
                {t('studio:preflight.breakdownTitle')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {AXIS_DISPLAY_ROWS.map(({ key, labelKey }) => {
                  const score = verdict.scores[key] ?? 5;
                  const displayLabel =
                    verdict.mode === 'visual_montage' && key === 'spokenCraftAndAntiSlop'
                      ? t('studio:preflight.axes.textAndVisualPurity')
                      : t(labelKey);
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[#08090a] border border-white/[0.07] px-2.5 py-1.5 min-w-0"
                    >
                      <span className="text-[11px] text-[#d0d6e0] line-clamp-2 min-w-0">
                        {displayLabel}
                      </span>
                      <span
                        className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${getAxisScoreColor(score)}`}
                      >
                        {score}/10
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Block 1 — Exact Failure Risk Map */}
          <section
            data-testid="preflight-failure-risk-map"
            className="rounded-xl bg-[#111215] border border-white/[0.09] p-4 space-y-2.5"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" aria-hidden="true" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#f7f8f8]">
                {t('studio:preflight.failureRiskTitle')}
              </h3>
            </div>
            {verdict.failureRiskMap.length === 0 ? (
              <div className="rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                {t('studio:preflight.noFailureRisks')}
              </div>
            ) : (
              <ul className="space-y-2">
                {verdict.failureRiskMap.map((risk, idx) => (
                  <li
                    key={`${risk.timestamp}-${idx}`}
                    className="rounded-lg bg-[#08090a] border border-white/[0.08] p-2.5 space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-[#f7f8f8] tabular-nums">
                        {risk.timestamp}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase border ${
                          risk.severity === 'critical'
                            ? 'border-rose-400/30 bg-rose-500/10 text-rose-300'
                            : 'border-sky-400/30 bg-sky-500/10 text-sky-300'
                        }`}
                      >
                        {risk.severity === 'critical'
                          ? t('studio:preflight.severity.critical')
                          : t('studio:preflight.severity.warning')}
                      </span>
                    </div>
                    <p className="text-xs text-[#d0d6e0] leading-relaxed">{risk.issue}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Block 2 — Viral Upside Drivers */}
          <section
            data-testid="preflight-upside-drivers"
            className="rounded-xl bg-[#111215] border border-white/[0.09] p-4 space-y-2.5"
          >
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#f7f8f8]">
                {t('studio:preflight.upsideDriversTitle')}
              </h3>
            </div>
            {verdict.viralUpsideDrivers.length === 0 ? (
              <p className="text-xs text-[#8a8f98]">
                {t('studio:preflight.noUpsideDrivers')}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {verdict.viralUpsideDrivers.map((driver, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 text-xs text-[#d0d6e0] leading-relaxed"
                  >
                    <CheckCircle2
                      className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{driver}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Block 3 — Minimum Viable Fix & Action Footer */}
          <section
            data-testid="preflight-mvf-block"
            className="rounded-xl bg-[#111215] border border-white/[0.09] p-4 space-y-3"
          >
            <div className="flex items-center gap-2">
              {verdict.stance === 'STRONG_AGREE_STOP_EDITING' ? (
                <Clapperboard className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
              )}
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#f7f8f8]">
                {verdict.stance === 'STRONG_AGREE_STOP_EDITING'
                  ? t('studio:preflight.filmReadyTitle')
                  : t('studio:preflight.mvfTitle')}
              </h3>
            </div>

            {verdict.stance === 'STRONG_AGREE_STOP_EDITING' ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 p-3 text-xs text-emerald-200 leading-relaxed">
                  <strong className="font-semibold text-emerald-300">
                    {t('studio:preflight.filmReadyLead')}
                  </strong>{' '}
                  {t('studio:preflight.filmReadyBody')}
                </div>
                <button
                  type="button"
                  data-testid="preflight-open-teleprompter-btn"
                  onClick={onOpenTeleprompter}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold cursor-pointer transition-colors"
                >
                  <Clapperboard className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t('studio:preflight.openTeleprompter')}</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-[#f7f8f8] leading-relaxed rounded-lg bg-[#08090a] border border-white/[0.08] p-3">
                  {verdict.minimumViableFix || t('studio:preflight.mvfFallback')}
                </p>
                <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
                  <button
                    type="button"
                    data-testid="preflight-discuss-ai-btn"
                    onClick={() => onDiscussWithAiAgent(verdict)}
                    className="flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold cursor-pointer transition-colors text-center"
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="line-clamp-2">{t('studio:preflight.discussWithAi')}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid="preflight-rerun-btn"
                    onClick={onRerun}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#191a1f] hover:bg-white/[0.08] border border-white/[0.12] text-[#f7f8f8] text-xs font-medium cursor-pointer transition-colors text-center"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('studio:preflight.rerunCheck')}</span>
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );

  if (isMobileViewport) {
    return (
      <MobileSheet
        open={open}
        onClose={onClose}
        title={t('studio:preflight.mobileTitle')}
        subtitle={t('studio:preflight.mobileSubtitle')}
        heightMode="tall"
        overlayId="script-preflight-sheet"
        testId="script-preflight-drawer"
        ariaLabel={t('studio:preflight.dialogAria')}
      >
        <div className="p-4 pb-6">{content}</div>
      </MobileSheet>
    );
  }

  return (
    <OverlayPortal overlayId="script-preflight-drawer" lockScroll>
      <div
        className={`fixed inset-0 flex justify-end bg-[#08090a]/75 ${LAYER_CLASS.MODAL_DIALOG}`}
        role="dialog"
        aria-modal="true"
        aria-label={t('studio:preflight.dialogAria')}
        data-testid="script-preflight-drawer"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="w-full max-w-lg h-full bg-[#08090a] border-l border-white/[0.09] flex flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/[0.09] bg-[#111215] shrink-0">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#f7f8f8] line-clamp-2">
                  {t('studio:preflight.drawerTitle')}
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#191a1f] border border-white/[0.09] text-[10px] font-mono text-[#d0d6e0] shrink-0">
                  {t('studio:preflight.zeroCreditsBadge')}
                </span>
              </div>
              <p className="text-[11px] text-[#8a8f98] mt-0.5 line-clamp-2">
                {t('studio:preflight.drawerSubtitle')}
              </p>
            </div>
            <button
              type="button"
              data-testid="preflight-close-btn"
              onClick={onClose}
              aria-label={t('studio:preflight.closeAria')}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#191a1f] hover:bg-white/[0.1] border border-white/[0.09] text-[#d0d6e0] hover:text-[#f7f8f8] cursor-pointer transition-colors shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-5">{content}</div>
        </div>
      </div>
    </OverlayPortal>
  );
};
