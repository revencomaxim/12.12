import React, { useEffect, useState } from 'react';
import { Brain, Check, Loader2, RotateCcw, X } from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import {
  BRAIN_PREFERENCE_CATEGORY_LABELS,
  type BrainPreferenceCategory,
  type BrainPreferenceProposal,
  type UpdatedBrainPreferencesPayload,
} from '../constants/brainPreferences';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export type BrainPreferenceCardState = 'pending' | 'saved' | 'dismissed' | 'undone';

interface BrainPreferenceConfirmCardProps {
  profileId: string;
  profileName: string;
  proposals: BrainPreferenceProposal[];
  committedProposals?: BrainPreferenceProposal[];
  cardState?: BrainPreferenceCardState;
  clientBaseline?: Partial<UpdatedBrainPreferencesPayload>;
  onCommitSuccess?: (
    updatedPreferences: UpdatedBrainPreferencesPayload,
    savedItems: BrainPreferenceProposal[]
  ) => void;
  onUndoSuccess?: (updatedPreferences: UpdatedBrainPreferencesPayload) => void;
  onDismiss?: () => void;
  compact?: boolean;
}

const CATEGORY_BADGE_STYLE: Record<BrainPreferenceCategory, string> = {
  taboo_word: 'bg-rose-500/12 text-rose-300 border-rose-400/25',
  disliked_format: 'bg-violet-500/12 text-violet-300 border-violet-400/25',
  disliked_style: 'bg-sky-500/12 text-sky-300 border-sky-400/25',
  disliked_archetype: 'bg-violet-500/12 text-violet-300 border-violet-400/25',
  memory_rule: 'bg-emerald-500/12 text-emerald-300 border-emerald-400/25',
};

export const BrainPreferenceConfirmCard: React.FC<BrainPreferenceConfirmCardProps> = ({
  profileId,
  profileName,
  proposals,
  committedProposals,
  cardState,
  clientBaseline,
  onCommitSuccess,
  onUndoSuccess,
  onDismiss,
  compact = false,
}) => {
  useRequireNamespace('board');
  const { t } = useLanguage();
  const initialSaved =
    cardState === 'saved' || (Array.isArray(committedProposals) && committedProposals.length > 0);
  const [status, setStatus] = useState<BrainPreferenceCardState>(
    cardState || (initialSaved ? 'saved' : 'pending')
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() => proposals.map((p) => p.id));
  const [savedItems, setSavedItems] = useState<BrainPreferenceProposal[]>(() =>
    committedProposals && committedProposals.length > 0 ? committedProposals : []
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (cardState && cardState !== status) {
      setStatus(cardState);
    }
  }, [cardState]);

  useEffect(() => {
    if (committedProposals && committedProposals.length > 0) {
      setSavedItems(committedProposals);
      if (status === 'pending') {
        setStatus('saved');
      }
    }
  }, [committedProposals]);

  useEffect(() => {
    setSelectedIds(proposals.map((p) => p.id));
  }, [proposals]);

  const activeItems = status === 'saved' && savedItems.length > 0 ? savedItems : proposals;
  if (!activeItems || activeItems.length === 0) return null;

  const safeProfileName = (profileName || 'Active Profile').trim();
  const showCheckboxes = proposals.length >= 2 && status === 'pending';

  const toggleItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSave = async () => {
    const chosen =
      proposals.length >= 2
        ? proposals.filter((p) => selectedIds.includes(p.id))
        : proposals;
    if (chosen.length === 0 || isSubmitting) return;

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const resp = await aiFetch('/api/creator-brain/preferences/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: profileId || 'profile-primary',
          proposals: chosen,
          ...(clientBaseline ? { clientBaseline } : {}),
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        appliedProposals?: BrainPreferenceProposal[];
        updatedPreferences?: UpdatedBrainPreferencesPayload;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not save to Creator Brain.');
      }
      const applied =
        Array.isArray(data.appliedProposals) && data.appliedProposals.length > 0
          ? data.appliedProposals
          : chosen;
      setSavedItems(applied);
      setStatus('saved');
      if (data.updatedPreferences) {
        onCommitSuccess?.(data.updatedPreferences, applied);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUndo = async () => {
    const targets = savedItems.length > 0 ? savedItems : proposals;
    if (targets.length === 0 || isSubmitting) return;

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      let latestUpdated: UpdatedBrainPreferencesPayload | undefined;
      let rollingBaseline: Partial<UpdatedBrainPreferencesPayload> | undefined = clientBaseline;
      for (const item of targets) {
        const resp = await aiFetch('/api/creator-brain/preferences/remove', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: profileId || 'profile-primary',
            category: item.category,
            value: item.value,
            ...(rollingBaseline ? { clientBaseline: rollingBaseline } : {}),
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          updatedPreferences?: UpdatedBrainPreferencesPayload;
        };
        if (!resp.ok || !data.ok) {
          throw new Error(data.error || 'Could not undo preference.');
        }
        if (data.updatedPreferences) {
          latestUpdated = data.updatedPreferences;
          rollingBaseline = data.updatedPreferences;
        }
      }
      setStatus('undone');
      if (latestUpdated) {
        onUndoSuccess?.(latestUpdated);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Undo failed. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDismiss = () => {
    setStatus('dismissed');
    onDismiss?.();
  };

  if (status === 'dismissed') {
    return (
      <div
        data-testid="brain-preference-card-dismissed"
        className="mt-2.5 px-3 py-1.5 rounded-lg border border-white/[0.06] bg-white/[0.02] text-[11px] text-zinc-500 flex items-center gap-1.5"
      >
        <X className="w-3 h-3 text-zinc-500 shrink-0" />
        <span>{t('board:preferenceCard.dismissedCreatorBrainUnchanged')}</span>
      </div>
    );
  }

  if (status === 'undone') {
    return (
      <div
        data-testid="brain-preference-card-undone"
        className="mt-2.5 px-3 py-1.5 rounded-lg border border-white/[0.08] bg-white/[0.02] text-[11px] text-zinc-400 flex items-center gap-1.5"
      >
        <RotateCcw className="w-3 h-3 text-zinc-400 shrink-0" />
        <span>{t('board:preferenceCard.removedFrom')}{' '}{safeProfileName}{t('board:preferenceCard.sCreatorBrain')}</span>
      </div>
    );
  }

  if (status === 'saved') {
    return (
      <div
        data-testid="brain-preference-card-saved"
        className={`mt-2.5 rounded-xl border border-emerald-500/25 bg-[#0E1412] ${
          compact ? 'px-2.5 py-2' : 'px-3.5 py-2.5'
        } space-y-1.5`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-emerald-300 min-w-0">
            <Brain className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate">{t('board:preferenceCard.savedToCreatorBrain')}</span>
          </div>
          <button
            type="button"
            data-testid="brain-preference-undo-btn"
            disabled={isSubmitting}
            onClick={() => void handleUndo()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.09] text-[11px] font-medium text-zinc-300 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            {isSubmitting ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <RotateCcw className="w-3 h-3" />
            )}
            <span>{t('board:preferenceCard.undo')}</span>
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {activeItems.map((item) => (
            <span
              key={item.id}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] text-[11px] text-zinc-200"
            >
              <span className="text-[10px] uppercase tracking-wide text-zinc-400">
                {BRAIN_PREFERENCE_CATEGORY_LABELS[item.category]}
              </span>
              <span className="text-zinc-500">·</span>
              <span className="font-medium text-zinc-100">{item.displayLabel}</span>
            </span>
          ))}
        </div>
        {errorMsg && <p className="text-[11px] text-rose-400">{errorMsg}</p>}
      </div>
    );
  }

  return (
    <div
      data-testid="brain-preference-confirm-card"
      className={`mt-3 rounded-xl border border-white/[0.11] bg-[#111318] ${
        compact ? 'p-2.5 space-y-2' : 'p-3.5 space-y-2.5'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Brain className="w-3.5 h-3.5 text-[#8b5cf6] shrink-0" />
        <div className="text-[12px] font-semibold text-[#F3F4F6] truncate">{t('board:preferenceCard.saveTo')}{' '}{safeProfileName}{t('board:preferenceCard.sCreatorBrain2')}{' '}</div>
      </div>

      <div className="space-y-1.5">
        {proposals.map((item) => {
          const checked = selectedIds.includes(item.id);
          return (
            <label
              key={item.id}
              data-testid={`brain-preference-item-${item.id}`}
              className={`flex items-start gap-2.5 rounded-lg px-2.5 py-1.5 border transition-colors ${
                showCheckboxes ? 'cursor-pointer' : ''
              } ${
                checked || !showCheckboxes
                  ? 'border-white/[0.08] bg-white/[0.03]'
                  : 'border-white/[0.04] bg-transparent opacity-55'
              }`}
            >
              {showCheckboxes && (
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleItem(item.id)}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-white/25 bg-[#0B0C0E] accent-[#8b5cf6] cursor-pointer shrink-0"
                />
              )}
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border ${CATEGORY_BADGE_STYLE[item.category]}`}
                  >
                    {BRAIN_PREFERENCE_CATEGORY_LABELS[item.category]}
                  </span>
                  <span className="text-[12px] font-medium text-zinc-100 leading-snug">
                    {item.displayLabel}
                  </span>
                </div>
                {item.reason && (
                  <p className="text-[11px] text-zinc-400 leading-snug">{item.reason}</p>
                )}
              </div>
            </label>
          );
        })}
      </div>

      {errorMsg && <p className="text-[11px] text-rose-400">{errorMsg}</p>}

      <div className="flex items-center gap-2 pt-0.5">
        <button
          type="button"
          data-testid="brain-preference-save-btn"
          disabled={isSubmitting || (showCheckboxes && selectedIds.length === 0)}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#8b5cf6] hover:bg-[#8b5cf6] text-[#0B0C0E] text-[11.5px] font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          {isSubmitting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Check className="w-3.5 h-3.5" />
          )}
          <span>{t('board:preferenceCard.saveToBrain')}</span>
        </button>
        <button
          type="button"
          data-testid="brain-preference-dismiss-btn"
          disabled={isSubmitting}
          onClick={handleDismiss}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.1] bg-transparent hover:bg-white/[0.06] text-zinc-300 text-[11.5px] font-medium transition-colors cursor-pointer disabled:opacity-50"
        >{t('board:preferenceCard.dismiss')}{' '}</button>
      </div>
    </div>
  );
};
