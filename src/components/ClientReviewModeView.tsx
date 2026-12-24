import React, { useMemo, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Film,
  MessageSquarePlus,
  Send,
  Sparkles,
  AlertCircle,
  Check,
} from 'lucide-react';
import {
  addClientReviewComment,
  createDefaultScriptReviewState,
  loadClientReviewFeedback,
  mergeClientReviewStates,
  saveClientReviewFeedback,
  setClientReviewDecision,
  type ClientReviewSnapshot,
  type ScriptReviewCommentKind,
  type ScriptReviewState,
} from '../utils/clientReviewModel';

export interface ClientReviewModeViewProps {
  snapshot: ClientReviewSnapshot;
  initialReviewState?: ScriptReviewState | null;
  isInAppPreview?: boolean;
  onExitPreview?: () => void;
  onFeedbackChange?: (nextState: ScriptReviewState) => void;
}

function getStatusMeta(status: ScriptReviewState['status']): {
  label: string;
  className: string;
} {
  if (status === 'approved') {
    return {
      label: 'Approved for Filming',
      className: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300',
    };
  }
  if (status === 'changes_requested') {
    return {
      label: 'Changes Requested',
      className: 'bg-sky-500/15 border-[#38bdf8]/45 text-[#7dd3fc]',
    };
  }
  return {
    label: 'Awaiting Client Review',
    className: 'bg-white/[0.06] border-white/[0.14] text-[#CBD5E1]',
  };
}

export const ClientReviewModeView: React.FC<ClientReviewModeViewProps> = ({
  snapshot,
  initialReviewState,
  isInAppPreview = false,
  onExitPreview,
  onFeedbackChange,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [reviewState, setReviewState] = useState<ScriptReviewState>(() => {
    const local = loadClientReviewFeedback(snapshot.scriptId);
    const base =
      initialReviewState ||
      createDefaultScriptReviewState(snapshot.config);
    return mergeClientReviewStates(base, local);
  });

  const [reviewerName, setReviewerName] = useState<string>(
    reviewState.reviewerName || snapshot.config.clientLabel || ''
  );
  const [selectedBeatId, setSelectedBeatId] = useState<string>('__general__');
  const [commentKind, setCommentKind] = useState<ScriptReviewCommentKind>('edit_request');
  const [commentBody, setCommentBody] = useState<string>('');
  const [justSubmittedNotice, setJustSubmittedNotice] = useState<string | null>(null);

  const statusMeta = getStatusMeta(reviewState.status);

  const selectedBeat = useMemo(
    () => snapshot.beats.find((b) => b.id === selectedBeatId) || null,
    [snapshot.beats, selectedBeatId]
  );

  const commentsByBeatId = useMemo(() => {
    const map = new Map<string, ScriptReviewState['comments']>();
    for (const comment of reviewState.comments) {
      const key = comment.beatId || '__general__';
      const list = map.get(key) || [];
      list.push(comment);
      map.set(key, list);
    }
    return map;
  }, [reviewState.comments]);

  const commitState = (next: ScriptReviewState, notice?: string) => {
    setReviewState(next);
    saveClientReviewFeedback(snapshot.scriptId, next);
    onFeedbackChange?.(next);
    if (notice) {
      setJustSubmittedNotice(notice);
      window.setTimeout(() => setJustSubmittedNotice(null), 2600);
    }
  };

  const handleSubmitComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    const next = addClientReviewComment(reviewState, {
      authorName: reviewerName.trim() || 'Client Reviewer',
      body: commentBody.trim(),
      kind: commentKind,
      beatId: selectedBeat ? selectedBeat.id : undefined,
      beatLabel: selectedBeat ? `${selectedBeat.timeSegment} · ${selectedBeat.section}` : 'Overall Script',
    });
    commitState(next, 'Feedback saved and synced to the script.');
    setCommentBody('');
  };

  const handleDecision = (decision: 'approved' | 'changes_requested') => {
    const next = setClientReviewDecision(
      reviewState,
      decision,
      reviewerName.trim() || 'Client Reviewer'
    );
    commitState(
      next,
      decision === 'approved'
        ? 'Script approved for filming!'
        : 'Marked as changes requested.'
    );
  };

  return (
    <div
      data-testid="client-review-mode-view"
      className="min-h-screen w-full bg-[#070B0E] text-[#EEF4F7] overflow-x-hidden"
    >
      {/* Top Client Review Header */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0F14]/95 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-3.5 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {isInAppPreview && onExitPreview && (
              <button
                type="button"
                data-testid="client-review-exit-preview-btn"
                onClick={onExitPreview}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-xs font-medium text-[#E2E8F0] whitespace-nowrap cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('studio:clientReview.backToStudio')}</span>
              </button>
            )}
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[#38bdf8]/15 border border-[#38bdf8]/40 flex items-center justify-center shrink-0">
                <Film className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#38bdf8] truncate">
                  {t('studio:clientReview.youtumaxClientScriptReview')}
                  {snapshot.config.clientLabel ? ` · ${snapshot.config.clientLabel}` : ''}
                </div>
                <div className="text-xs sm:text-sm font-semibold text-[#F8FAFC] truncate">
                  {snapshot.title}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              data-testid="client-review-status-badge"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap ${statusMeta.className}`}
            >
              {reviewState.status === 'approved' ? (
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : reviewState.status === 'changes_requested' ? (
                <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{statusMeta.label}</span>
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-3.5 sm:px-6 py-5 sm:py-8 space-y-5">
        {justSubmittedNotice && (
          <div
            role="status"
            data-testid="client-review-toast"
            className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-3.5 py-2.5 text-xs font-medium text-emerald-200 flex items-center gap-2"
          >
            <Check className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
            <span>{justSubmittedNotice}</span>
          </div>
        )}

        {/* Script Overview & Approval Bar */}
        <section className="rounded-2xl bg-[#10151C] border border-white/[0.08] p-4 sm:p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-[#94A3B8]">
                <span className="text-[#38bdf8] uppercase tracking-wider">{t('studio:clientReview.scriptBlueprint')}</span>
                <span className="tabular-nums">{snapshot.targetLength}</span>
                <span className="tabular-nums">{snapshot.beats.length}{' '}{t('studio:clientReview.beats')}</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#F8FAFC]">
                {snapshot.title}
              </h1>
              {snapshot.subtitle && (
                <p className="text-sm text-[#94A3B8] leading-relaxed">{snapshot.subtitle}</p>
              )}
              {snapshot.goal && (
                <p className="text-xs text-[#CBD5E1] pt-1">
                  <span className="text-[#8CA0AB] font-medium">{t('studio:clientReview.goal')}{' '}</span>
                  {snapshot.goal}
                </p>
              )}
            </div>

            {snapshot.config.allowApproval && (
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="client-review-request-changes-btn"
                  onClick={() => handleDecision('changes_requested')}
                  className={`inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    reviewState.status === 'changes_requested'
                      ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc]'
                      : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.12] text-[#E2E8F0]'
                  }`}
                >
                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('studio:clientReview.requestChanges')}</span>
                </button>
                <button
                  type="button"
                  data-testid="client-review-approve-btn"
                  onClick={() => handleDecision('approved')}
                  className={`inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    reviewState.status === 'approved'
                      ? 'bg-emerald-500 text-[#05110B]'
                      : 'bg-[#38bdf8] hover:bg-[#38bdf8] text-[#080B0E]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{reviewState.status === 'approved' ? t('studio:auto.approved') : t('studio:auto.approveScript')}</span>
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Main 2-Column Responsive Workspace: Beat Script + Feedback Composer */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Beat-by-Beat Script */}
          <div className="lg:col-span-7 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2 px-1">
              <h2 className="text-xs font-mono uppercase tracking-[0.1em] text-[#94A3B8]">
                {t('studio:clientReview.beatByBeatScript')}{snapshot.beats.length})
              </h2>
              {snapshot.config.allowComments && (
                <span className="text-[11px] text-[#64748B]">
                  {t('studio:clientReview.tapAnyBeatToLeaveTime')}
                </span>
              )}
            </div>

            {snapshot.beats.map((beat, idx) => {
              const beatComments = commentsByBeatId.get(beat.id) || [];
              const isSelected = selectedBeatId === beat.id;
              return (
                <article
                  key={beat.id}
                  data-testid={`client-review-beat-${idx}`}
                  className={`rounded-2xl border p-4 space-y-2.5 transition-colors ${
                    isSelected
                      ? 'bg-[#141A23] border-[#38bdf8]/65'
                      : 'bg-[#10151C] border-white/[0.08] hover:border-white/[0.15]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11px] font-mono font-semibold text-[#38bdf8] tabular-nums">
                        {beat.timeSegment}
                      </span>
                      <span className="text-xs font-semibold text-[#F8FAFC] truncate">
                        {beat.section}
                      </span>
                    </div>
                    {snapshot.config.allowComments && (
                      <button
                        type="button"
                        data-testid={`client-review-select-beat-${idx}`}
                        onClick={() => setSelectedBeatId(beat.id)}
                        className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg bg-white/[0.05] hover:bg-[#38bdf8]/15 border border-white/[0.08] hover:border-[#38bdf8]/45 text-[11px] font-medium text-[#CBD5E1] hover:text-[#7dd3fc] whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <MessageSquarePlus className="w-3 h-3" aria-hidden="true" />
                        <span>
                          {beatComments.length > 0
                            ? t('studio:plurals.noteCount', { count: beatComments.length })
                            : t('studio:auto.comment')}
                        </span>
                      </button>
                    )}
                  </div>

                  {beat.spokenScript && (
                    <p className="text-sm sm:text-[15px] text-[#F1F5F9] leading-relaxed whitespace-pre-wrap">
                      {t('studio:clientReview.ldquo')}{beat.spokenScript}{t('studio:clientReview.rdquo')}
                    </p>
                  )}

                  {beat.onScreenText && (
                    <div className="rounded-lg bg-[#090D12] border border-white/[0.07] px-3 py-2">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-[#38bdf8] block mb-0.5">
                        {t('studio:clientReview.onScreenText')}
                      </span>
                      <span className="text-xs font-medium text-[#E2E8F0]">
                        {beat.onScreenText}
                      </span>
                    </div>
                  )}

                  {snapshot.config.showVisualCues && beat.visualCue && (
                    <div className="text-xs text-[#94A3B8] leading-relaxed">
                      <span className="text-[#64748B] font-mono uppercase text-[10px] mr-1.5">
                        {t('studio:clientReview.visual')}
                      </span>
                      {beat.visualCue}
                    </div>
                  )}

                  {beatComments.length > 0 && (
                    <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                      {beatComments.map((comment) => (
                        <div
                          key={comment.id}
                          className="rounded-lg bg-[#090D12] border border-white/[0.06] px-3 py-2 text-xs space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[10.5px]">
                            <span className="font-semibold text-[#F8FAFC]">
                              {comment.authorName}
                            </span>
                            <span
                              className={
                                comment.kind === 'edit_request'
                                  ? 'text-[#7dd3fc] font-mono uppercase'
                                  : 'text-[#94A3B8] font-mono uppercase'
                              }
                            >
                              {comment.kind === 'edit_request' ? t('studio:auto.editRequest') : t('studio:auto.note')}
                            </span>
                          </div>
                          <p className="text-[#CBD5E1] leading-relaxed">{comment.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}

            {snapshot.caption && (
              <section className="rounded-2xl bg-[#10151C] border border-white/[0.08] p-4 space-y-1.5">
                <h3 className="text-[11px] font-mono uppercase tracking-[0.09em] text-[#94A3B8]">
                  {t('studio:clientReview.captionDraft')}
                </h3>
                <p className="text-xs sm:text-sm text-[#CBD5E1] leading-relaxed whitespace-pre-wrap">
                  {snapshot.caption}
                </p>
              </section>
            )}
          </div>

          {/* Right: Feedback & Comments Panel */}
          <aside className="lg:col-span-5 space-y-4 lg:sticky lg:top-20 min-w-0">
            {snapshot.config.allowComments && (
              <form
                onSubmit={handleSubmitComment}
                data-testid="client-review-comment-form"
                className="rounded-2xl bg-[#10151C] border border-white/[0.08] p-4 sm:p-5 space-y-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-[#F8FAFC]">{t('studio:clientReview.leaveScriptFeedback')}</h2>
                  </div>
                  <span className="text-[11px] font-mono text-[#94A3B8] tabular-nums">
                    {reviewState.comments.length}{' '}{t('studio:clientReview.total')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#94A3B8] font-medium">{t('studio:clientReview.yourName')}</span>
                    <input
                      type="text"
                      data-testid="client-review-name-input"
                      value={reviewerName}
                      onChange={(e) => setReviewerName(e.target.value)}
                      placeholder={t('studio:clientReview.eGAlexBrandLead')}
                      className="w-full min-h-[38px] px-3 rounded-lg bg-[#090D12] border border-white/[0.1] focus:border-[#38bdf8] focus:outline-none text-xs text-[#F8FAFC] placeholder:text-[#475569]"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#94A3B8] font-medium">{t('studio:clientReview.targetBeat')}</span>
                    <select
                      data-testid="client-review-beat-select"
                      value={selectedBeatId}
                      onChange={(e) => setSelectedBeatId(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#090D12] border border-white/[0.1] focus:border-[#38bdf8] focus:outline-none text-xs text-[#F8FAFC]"
                    >
                      <option value="__general__">{t('studio:clientReview.overallScript')}</option>
                      {snapshot.beats.map((b, i) => (
                        <option key={b.id} value={b.id}>
                          {t('studio:clientReview.beat')}{' '}{i + 1}: {b.timeSegment} · {b.section}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'edit_request', label: 'Edit Request' },
                      { id: 'note', label: 'General Note' },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setCommentKind(option.id)}
                      className={`flex-1 min-h-[34px] px-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        commentKind === option.id
                          ? 'bg-[#38bdf8]/15 border-[#38bdf8]/55 text-[#7dd3fc]'
                          : 'bg-[#090D12] border-white/[0.08] text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>

                <textarea
                  data-testid="client-review-comment-input"
                  rows={3}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder={
                    selectedBeat
                      ? t('studio:auto.suggestATighterLineOr', { v1: selectedBeat.section })
                      : t('studio:auto.addOverallScriptNotesCta')
                  }
                  className="w-full p-3 rounded-xl bg-[#090D12] border border-white/[0.1] focus:border-[#38bdf8] focus:outline-none text-xs sm:text-sm text-[#F8FAFC] placeholder:text-[#475569] resize-y"
                />

                <button
                  type="submit"
                  data-testid="client-review-submit-comment-btn"
                  disabled={!commentBody.trim()}
                  className="w-full inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[#38bdf8] hover:bg-[#38bdf8] disabled:opacity-45 disabled:cursor-not-allowed text-[#080B0E] text-xs font-semibold cursor-pointer transition-colors"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('studio:clientReview.postFeedback')}</span>
                </button>
              </form>
            )}

            {/* Activity Feed */}
            <div className="rounded-2xl bg-[#10151C] border border-white/[0.08] p-4 space-y-2.5">
              <h3 className="text-xs font-mono uppercase tracking-[0.09em] text-[#94A3B8]">
                {t('studio:clientReview.feedbackActivity')}{reviewState.comments.length})
              </h3>
              {reviewState.comments.length === 0 ? (
                <p className="text-xs text-[#64748B] leading-relaxed">
                  {t('studio:clientReview.noCommentsYetSelectAnyBeat')}
                </p>
              ) : (
                <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                  {reviewState.comments.map((comment) => (
                    <div
                      key={comment.id}
                      className="rounded-xl bg-[#090D12] border border-white/[0.07] p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-[#F8FAFC] truncate">
                          {comment.authorName}
                        </span>
                        <span className="text-[10px] font-mono text-[#38bdf8] shrink-0">
                          {comment.beatLabel || t('studio:auto.overall')}
                        </span>
                      </div>
                      <p className="text-xs text-[#CBD5E1] leading-relaxed">{comment.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
};
