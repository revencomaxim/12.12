import React, { useMemo, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Link2,
  MessageSquare,
  Sparkles,
  X,
  AlertCircle,
  Clock,
} from 'lucide-react';
import type { ScriptBlueprint } from '../types/script';
import {
  buildClientReviewShareUrl,
  buildClientReviewSnapshot,
  createDefaultScriptReviewState,
  loadClientReviewFeedback,
  mergeClientReviewStates,
  resolveClientReviewComment,
  saveClientReviewFeedback,
  type ScriptReviewShareConfig,
  type ScriptReviewState,
} from '../utils/clientReviewModel';
import { OverlayPortal } from './OverlayPortal';
import { LAYER_CLASS } from '../utils/layerScale';

export interface ScriptReviewShareModalProps {
  isOpen: boolean;
  script: ScriptBlueprint;
  onClose: () => void;
  onUpdateReviewState: (nextState: ScriptReviewState) => void;
  onOpenPreviewMode: (snapshotConfig: ScriptReviewShareConfig) => void;
  onApplyFeedbackToBeat?: (beatId: string, feedbackText: string) => void;
}

export const ScriptReviewShareModal: React.FC<ScriptReviewShareModalProps> = ({
  isOpen,
  script,
  onClose,
  onUpdateReviewState,
  onOpenPreviewMode,
  onApplyFeedbackToBeat,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const initialMerged = useMemo(() => {
    const local = loadClientReviewFeedback(script.id);
    return mergeClientReviewStates(
      script.reviewFeedback || createDefaultScriptReviewState(),
      local
    );
  }, [script.id, script.reviewFeedback]);

  const [config, setConfig] = useState<ScriptReviewShareConfig>(initialMerged.config);
  const [copiedLink, setCopiedLink] = useState(false);

  const mergedState = useMemo(
    () => ({
      ...initialMerged,
      config,
    }),
    [initialMerged, config]
  );

  const shareUrl = useMemo(() => {
    const snapshot = buildClientReviewSnapshot(script, config);
    const originHref =
      typeof window !== 'undefined' ? window.location.href : 'https://youtumax.com/';
    return buildClientReviewShareUrl(originHref, snapshot);
  }, [script, config]);

  if (!isOpen) return null;

  const persistConfig = (patch: Partial<ScriptReviewShareConfig>) => {
    const nextConfig: ScriptReviewShareConfig = { ...config, ...patch };
    setConfig(nextConfig);
    const nextState: ScriptReviewState = {
      ...mergedState,
      config: nextConfig,
      updatedAt: new Date().toISOString(),
    };
    saveClientReviewFeedback(script.id, nextState);
    onUpdateReviewState(nextState);
  };

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // Clipboard fallback ignored cleanly in restricted iframes
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleToggleResolve = (commentId: string, currentlyResolved: boolean) => {
    const nextState = resolveClientReviewComment(mergedState, commentId, !currentlyResolved);
    saveClientReviewFeedback(script.id, nextState);
    onUpdateReviewState(nextState);
  };

  const unresolvedCount = mergedState.comments.filter((c) => !c.resolved).length;

  return (
    <OverlayPortal>
      <div
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4`}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('studio:reviewShare.shareableClientReviewLink')}
          data-testid="script-review-share-modal"
          className="w-full sm:max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#0D1319] border border-white/[0.12] shadow-2xl p-4 sm:p-6 space-y-5"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.1em] text-[#38bdf8]">
                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('studio:reviewShare.shareableClientReviewMode')}</span>
              </div>
              <h2 className="text-base sm:text-lg font-semibold text-[#F8FAFC] truncate">
                {script.title || t('studio:common.untitledScript')}
              </h2>
              <p className="text-xs text-[#94A3B8]">
                {t('studio:reviewShare.sendACleanLoginFreeReview')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('studio:reviewShare.closeClientReviewModal')}
              className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/[0.08] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Current Review Status + Quick Actions */}
          <div className="rounded-xl bg-[#111821] border border-white/[0.08] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                {mergedState.status === 'approved' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                ) : mergedState.status === 'changes_requested' ? (
                  <AlertCircle className="w-4 h-4 text-[#38bdf8]" aria-hidden="true" />
                ) : (
                  <Clock className="w-4 h-4 text-[#94A3B8]" aria-hidden="true" />
                )}
                <span className="font-semibold text-[#F8FAFC]">
                  {mergedState.status === 'approved'
                    ? t('studio:auto.approvedForFilming')
                    : mergedState.status === 'changes_requested'
                      ? t('studio:auto.changesRequested')
                      : t('studio:auto.pendingClientReview')}
                </span>
                {mergedState.reviewerName && (
                  <span className="text-[#94A3B8]">{t('studio:reviewShare.by')}{' '}{mergedState.reviewerName}</span>
                )}
              </div>
              <span className="text-[11px] font-mono text-[#94A3B8] tabular-nums">
                {t('studio:plurals.openNotes', { count: unresolvedCount })}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                data-testid="copy-client-review-link-btn"
                onClick={() => void handleCopyShareLink()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[#38bdf8] hover:bg-[#38bdf8] text-[#080B0E] text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
              >
                {copiedLink ? (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedLink ? t('studio:auto.clientReviewLinkCopied') : t('studio:auto.copyShareableClientLink')}</span>
              </button>

              <button
                type="button"
                data-testid="preview-client-review-btn"
                onClick={() => onOpenPreviewMode(config)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.12] text-[#F1F5F9] text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
              >
                <Eye className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                <span>{t('studio:reviewShare.openReviewMode')}</span>
              </button>
            </div>
          </div>

          {/* Share Permissions & Client Label */}
          <div className="rounded-xl bg-[#10151C] border border-white/[0.08] p-3.5 space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-[0.09em] text-[#94A3B8]">
              {t('studio:reviewShare.reviewLinkSettings')}
            </div>

            <label className="block space-y-1">
              <span className="text-xs text-[#CBD5E1] font-medium">
                {t('studio:reviewShare.clientSponsorNameOptional')}
              </span>
              <input
                type="text"
                value={config.clientLabel || ''}
                onChange={(e) => persistConfig({ clientLabel: e.target.value })}
                placeholder={t('studio:reviewShare.eGNikeFitnessCampaign')}
                className="w-full min-h-[38px] px-3 rounded-lg bg-[#090D12] border border-white/[0.1] focus:border-[#38bdf8] focus:outline-none text-xs text-[#F8FAFC] placeholder:text-[#475569]"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  { key: 'allowComments', label: 'Beat Comments' },
                  { key: 'allowApproval', label: 'Sign-Off Button' },
                  { key: 'showVisualCues', label: 'Show Visual Cues' },
                ] as const
              ).map((toggle) => (
                <button
                  key={toggle.key}
                  type="button"
                  onClick={() => persistConfig({ [toggle.key]: !config[toggle.key] })}
                  className={`flex items-center justify-between gap-2 min-h-[38px] px-3 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                    config[toggle.key]
                      ? 'bg-[#38bdf8]/12 border-[#38bdf8]/45 text-[#7dd3fc]'
                      : 'bg-[#090D12] border-white/[0.08] text-[#94A3B8]'
                  }`}
                >
                  <span>{toggle.label}</span>
                  <span className="text-[10px] font-mono uppercase">
                    {config[toggle.key] ? 'ON' : 'OFF'}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Client Feedback Inbox */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
                <MessageSquare className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                <span>{t('studio:reviewShare.clientFeedbackInbox')}{mergedState.comments.length})</span>
              </div>
            </div>

            {mergedState.comments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0B1015] p-4 text-center space-y-1">
                <p className="text-xs text-[#94A3B8]">
                  {t('studio:reviewShare.noClientCommentsYetCopyThe')}
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                {mergedState.comments.map((comment) => (
                  <div
                    key={comment.id}
                    className={`rounded-xl border p-3 space-y-2 ${
                      comment.resolved
                        ? 'bg-[#0A0F14]/60 border-white/[0.05] opacity-65'
                        : 'bg-[#10161E] border-white/[0.1]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-[#F8FAFC] truncate">
                          {comment.authorName}
                        </span>
                        <span className="text-[10px] font-mono text-[#38bdf8]">
                          {comment.beatLabel || t('studio:clientReview.overallScript')}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleResolve(comment.id, Boolean(comment.resolved))}
                        className="text-[11px] font-medium text-[#94A3B8] hover:text-emerald-300 cursor-pointer"
                      >
                        {comment.resolved ? t('studio:auto.reopen') : t('studio:auto.markResolved')}
                      </button>
                    </div>
                    <p className="text-xs text-[#CBD5E1] leading-relaxed">{comment.body}</p>
                    {comment.beatId && !comment.resolved && onApplyFeedbackToBeat && (
                      <button
                        type="button"
                        onClick={() => {
                          onApplyFeedbackToBeat(comment.beatId!, comment.body);
                          handleToggleResolve(comment.id, false);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#38bdf8] hover:text-[#7dd3fc] cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" aria-hidden="true" />
                        <span>{t('studio:reviewShare.appendNoteToBeatDeliveryCue')}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
};
