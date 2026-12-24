import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  Check,
  Edit3,
  Flame,
  Loader2,
  Pin,
  PinOff,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { OverlayPortal } from './OverlayPortal';
import { LAYER_CLASS } from '../utils/layerScale';
import {
  computeSheetBackdropOpacity,
  evaluateSwipeMinimizeMove,
  lockWorkspaceBackgroundScroll,
  shouldCommitSwipeMinimize,
} from '../utils/videoDetailsSheetUtils';
import type {
  GoldenExemplar,
  ScriptPlaybookRule,
  ScriptPlaybookStats,
} from '../types/scriptPlaybook';
import type { ScriptBlueprint } from '../types/script';
import {
  computePerformancePlaybookAnalytics,
  formatCompactMetric,
} from '../utils/performancePlaybookModel';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export type PlaybookTab = 'rules' | 'exemplars' | 'results';
export type PlaybookRuleFilter = 'all' | 'voice' | 'structure' | 'results';

export interface ScriptAiPlaybookModalProps {
  isOpen: boolean;
  onClose: () => void;
  rules: ScriptPlaybookRule[];
  exemplars: GoldenExemplar[];
  stats: ScriptPlaybookStats;
  loading: boolean;
  initialTab?: PlaybookTab;
  scripts?: ScriptBlueprint[];
  onTogglePinRule: (rule: ScriptPlaybookRule) => Promise<void> | void;
  onEditRuleText: (ruleId: string, nextRuleText: string) => Promise<void> | void;
  onDeleteItem: (itemId: string, kind: 'rule' | 'exemplar') => Promise<void> | void;
  onTogglePinExemplar?: (exemplar: GoldenExemplar) => Promise<void> | void;
}

const KNOWN_ARCHETYPE_SLUGS = new Set([
  'all',
  'talking_head',
  'cinematic_visual_montage',
  'numbered_steps_loop',
  'paradox_manifesto',
  'experiment_verdict',
  'mistake_reframe',
  'contrarian_tutorial',
  'case_study_breakdown',
  'general_short_form',
  'story_arc',
  'tutorial',
]);

function formatArchetypeLabel(
  slug: string,
  t: (key: string, params?: Record<string, string | number>, fallback?: string) => string
): string {
  const normalized = (slug || 'all').trim().toLowerCase();
  if (!normalized || normalized === 'all') return t('studio:playbook.archetypes.all');
  if (KNOWN_ARCHETYPE_SLUGS.has(normalized)) {
    return t(`studio:playbook.archetypes.${normalized}`);
  }
  return normalized
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatRuleSourceBadge(
  source: ScriptPlaybookRule['source'],
  t: (key: string, params?: Record<string, string | number>, fallback?: string) => string
): {
  label: string;
  className: string;
} {
  switch (source) {
    case 'banger_result':
      return {
        label: t('studio:playbook.ruleSource.banger_result'),
        className: 'bg-[#38bdf8]/15 text-[#38bdf8] border-[#38bdf8]/35',
      };
    case 'flop_guardrail':
      return {
        label: t('studio:playbook.ruleSource.flop_guardrail'),
        className: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
      };
    case 'quick_rewrite':
      return {
        label: t('studio:playbook.ruleSource.quick_rewrite'),
        className: 'bg-[#2BB3C0]/15 text-[#7DE3ED] border-[#2BB3C0]/35',
      };
    default:
      return {
        label: t('studio:playbook.ruleSource.edit_learned'),
        className: 'bg-white/[0.06] text-[#C6D5DC] border-white/[0.12]',
      };
  }
}

function formatExemplarSourceBadge(
  source: GoldenExemplar['source'],
  t: (key: string, params?: Record<string, string | number>, fallback?: string) => string
): {
  label: string;
  className: string;
} {
  switch (source) {
    case 'banger_result':
      return {
        label: t('studio:playbook.exemplarSource.banger_result'),
        className: 'bg-[#38bdf8]/15 text-[#38bdf8] border-[#38bdf8]/35',
      };
    case 'filmed_clean':
      return {
        label: t('studio:playbook.exemplarSource.filmed_clean'),
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
      };
    default:
      return {
        label: t('studio:playbook.exemplarSource.pinned'),
        className: 'bg-[#38bdf8]/20 text-[#7dd3fc] border-[#38bdf8]/45',
      };
  }
}

export const ScriptAiPlaybookModal: React.FC<ScriptAiPlaybookModalProps> = ({
  isOpen,
  onClose,
  rules,
  exemplars,
  stats,
  loading,
  initialTab = 'rules',
  scripts = [],
  onTogglePinRule,
  onEditRuleText,
  onDeleteItem,
  onTogglePinExemplar,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<PlaybookTab>(initialTab);
  const resultsAnalytics = useMemo(
    () => computePerformancePlaybookAnalytics(scripts),
    [scripts]
  );
  const [ruleFilter, setRuleFilter] = useState<PlaybookRuleFilter>('all');
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingRuleText, setEditingRuleText] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Mobile swipe-down sheet state
  const [dragOffsetY, setDragOffsetY] = useState<number>(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState<boolean>(false);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setEditingRuleId(null);
    setEditingRuleText('');
    setDragOffsetY(0);
    setIsDraggingSheet(false);
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const unlock = lockWorkspaceBackgroundScroll();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (editingRuleId) {
          setEditingRuleId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unlock();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, editingRuleId]);

  const filteredRules = useMemo(() => {
    return rules.filter((rule) => {
      if (ruleFilter === 'all') return true;
      if (ruleFilter === 'voice') return rule.scope === 'voice_style';
      if (ruleFilter === 'results') {
        return rule.source === 'banger_result' || rule.source === 'flop_guardrail';
      }
      return (
        rule.scope === 'structure_beat' &&
        rule.source !== 'banger_result' &&
        rule.source !== 'flop_guardrail'
      );
    });
  }, [rules, ruleFilter]);

  if (!isOpen) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    const scrollTop = scrollContainerRef.current?.scrollTop ?? 0;
    const decision = evaluateSwipeMinimizeMove({
      startX: touchStartRef.current.x,
      startY: touchStartRef.current.y,
      currentX: t.clientX,
      currentY: t.clientY,
      bodyScrollTop: scrollTop,
      isDragging: isDraggingSheet,
      startedFromHandle: scrollTop <= 2,
    });
    if (decision.isDragging) {
      setIsDraggingSheet(true);
      setDragOffsetY(decision.offsetY);
    } else {
      setIsDraggingSheet(false);
      setDragOffsetY(0);
    }
  };

  const handleTouchEnd = () => {
    if (isDraggingSheet && touchStartRef.current) {
      const elapsedMs = Math.max(1, Date.now() - touchStartRef.current.time);
      if (shouldCommitSwipeMinimize(dragOffsetY, elapsedMs)) {
        setIsDraggingSheet(false);
        setDragOffsetY(0);
        touchStartRef.current = null;
        onClose();
        return;
      }
    }
    setIsDraggingSheet(false);
    setDragOffsetY(0);
    touchStartRef.current = null;
  };

  const handleSaveEdit = async (ruleId: string) => {
    const trimmed = editingRuleText.trim();
    if (trimmed.length < 6) return;
    setBusyId(ruleId);
    try {
      await onEditRuleText(ruleId, trimmed);
      setEditingRuleId(null);
      setEditingRuleText('');
    } finally {
      setBusyId(null);
    }
  };

  const handlePinRuleClick = async (rule: ScriptPlaybookRule) => {
    setBusyId(rule.id);
    try {
      await onTogglePinRule(rule);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteClick = async (id: string, kind: 'rule' | 'exemplar') => {
    setBusyId(id);
    try {
      await onDeleteItem(id, kind);
    } finally {
      setBusyId(null);
    }
  };

  const backdropOpacity = computeSheetBackdropOpacity(dragOffsetY);

  return (
    <OverlayPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('studio:playbook.aiPlaybook')}
        data-testid="ai-playbook-modal"
        className={`fixed inset-0 flex items-end md:items-center justify-center p-0 md:p-4 overflow-x-hidden ${LAYER_CLASS.MODAL_DIALOG}`}
      >
        {/* Backdrop */}
        <div
          aria-hidden="true"
          onClick={onClose}
          style={{ opacity: backdropOpacity }}
          className="fixed inset-0 bg-[#05080A]/80 backdrop-blur-sm transition-opacity"
        />

        {/* Desktop Centered Modal / Mobile Swipe-Down Bottom Sheet */}
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          style={
            dragOffsetY > 0
              ? { transform: `translateY(${dragOffsetY}px)`, transition: 'none' }
              : undefined
          }
          className="relative w-full md:max-w-2xl max-h-[90dvh] md:max-h-[84dvh] flex flex-col bg-[#0B1216] border-t md:border border-white/[0.12] rounded-t-2xl md:rounded-2xl shadow-2xl overflow-hidden text-[#E9F0F3] transition-transform duration-200"
        >
          {/* Mobile Drag Handle */}
          <div className="flex md:hidden justify-center pt-2.5 pb-1 shrink-0">
            <div className="w-10 h-1 rounded-full bg-white/20" />
          </div>

          {/* Header */}
          <div className="flex items-start justify-between gap-3 px-4 md:px-5 pt-2 md:pt-4 pb-3 border-b border-white/[0.08] shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-[#38bdf8]/15 border border-[#38bdf8]/40 text-[#38bdf8] shrink-0">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <h2 className="text-base font-semibold tracking-tight text-[#F4F8FA]">
                  {t('studio:playbook.aiPlaybook')}
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#8CA0AB] leading-relaxed">
                {t('studio:playbook.craftRulesAndWinningScriptsLearned')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('studio:playbook.closeAiPlaybook')}
              data-testid="ai-playbook-close-btn"
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-[32px] rounded-lg text-[#8CA0AB] hover:text-white hover:bg-white/[0.06] transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Compact Stats + Tab Switcher */}
          <div className="px-4 md:px-5 py-2.5 bg-[#090F13] border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div
              role="tablist"
              aria-label={t('studio:playbook.playbookSections')}
              className="inline-flex items-center p-0.5 rounded-lg bg-[#10191F] border border-white/[0.08]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'rules'}
                data-testid="playbook-tab-rules"
                onClick={() => setActiveTab('rules')}
                className={`inline-flex items-center gap-1.5 min-h-[40px] md:min-h-[30px] px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  activeTab === 'rules'
                    ? 'bg-[#38bdf8] text-[#080C0F]'
                    : 'text-[#8CA0AB] hover:text-[#E9F0F3]'
                }`}
              >
                <span>{t('studio:playbook.learnedRules')}</span>
                <span
                  className={`text-[11px] px-1.5 py-0.2 rounded ${
                    activeTab === 'rules'
                      ? 'bg-[#080C0F]/15 text-[#080C0F]'
                      : 'bg-white/[0.06] text-[#9CB0BB]'
                  }`}
                >
                  {stats.totalRules}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'exemplars'}
                data-testid="playbook-tab-exemplars"
                onClick={() => setActiveTab('exemplars')}
                className={`inline-flex items-center gap-1.5 min-h-[40px] md:min-h-[30px] px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  activeTab === 'exemplars'
                    ? 'bg-[#38bdf8] text-[#080C0F]'
                    : 'text-[#8CA0AB] hover:text-[#E9F0F3]'
                }`}
              >
                <span>{t('studio:playbook.topExamples')}</span>
                <span
                  className={`text-[11px] px-1.5 py-0.2 rounded ${
                    activeTab === 'exemplars'
                      ? 'bg-[#080C0F]/15 text-[#080C0F]'
                      : 'bg-white/[0.06] text-[#9CB0BB]'
                  }`}
                >
                  {stats.totalExemplars}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'results'}
                data-testid="playbook-tab-results"
                onClick={() => setActiveTab('results')}
                className={`inline-flex items-center gap-1.5 min-h-[40px] md:min-h-[30px] px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  activeTab === 'results'
                    ? 'bg-[#38bdf8] text-[#080C0F]'
                    : 'text-[#8CA0AB] hover:text-[#E9F0F3]'
                }`}
              >
                <span>{t('studio:playbook.results')}</span>
                <span
                  className={`text-[11px] px-1.5 py-0.2 rounded ${
                    activeTab === 'results'
                      ? 'bg-[#080C0F]/15 text-[#080C0F]'
                      : 'bg-white/[0.06] text-[#9CB0BB]'
                  }`}
                >
                  {resultsAnalytics.loggedCount}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-[#7F94A0] font-mono">
              <span>{stats.rulesAppliedCount}{' '}{t('studio:playbook.applied')}</span>
            </div>
          </div>

          {/* Filter Chips (Tab 1 only) */}
          {activeTab === 'rules' && (
            <div className="px-4 md:px-5 pt-2.5 pb-1 flex flex-wrap items-center gap-1.5 shrink-0">
              {(
                [
                  { id: 'all', label: t('studio:playbook.filters.all') },
                  { id: 'voice', label: t('studio:playbook.filters.voice') },
                  { id: 'structure', label: t('studio:playbook.filters.structure') },
                  { id: 'results', label: t('studio:playbook.filters.results') },
                ] as const
              ).map((chip) => {
                const selected = ruleFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    data-testid={`playbook-filter-${chip.id}`}
                    onClick={() => setRuleFilter(chip.id)}
                    className={`min-h-[36px] md:min-h-[26px] px-2.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#38bdf8]/15 border-[#38bdf8]/50 text-[#7dd3fc]'
                        : 'bg-[#10191F] border-white/[0.08] text-[#8CA0AB] hover:text-[#E9F0F3] hover:border-white/[0.16]'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Scrollable Body */}
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto overflow-x-hidden px-4 md:px-5 py-3 space-y-2.5"
          >
            {loading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#8CA0AB]">
                <Loader2 className="w-5 h-5 animate-spin text-[#38bdf8]" />
                <span className="text-xs">{t('studio:playbook.loadingYourAiPlaybook')}</span>
              </div>
            ) : activeTab === 'rules' ? (
              filteredRules.length === 0 ? (
                <div
                  data-testid="playbook-rules-empty"
                  className="py-10 px-4 text-center rounded-xl border border-dashed border-white/[0.1] bg-[#0D161B]/60"
                >
                  <Sparkles className="w-6 h-6 mx-auto text-[#8b5cf6]/80 mb-2" />
                  <p className="text-sm font-medium text-[#E9F0F3]">
                    {rules.length === 0
                      ? 'Your AI Playbook learns automatically'
                      : 'No rules match this filter'}
                  </p>
                  <p className="mt-1 text-xs text-[#8CA0AB] max-w-md mx-auto leading-relaxed">
                    {rules.length === 0
                      ? 'Edit AI-generated script beats, run a Quick Rewrite, or log verified post-publish Results. Minor typos are ignored — only real craft preferences are saved.'
                      : 'Switch back to All to inspect every active voice, structure, and result rule.'}
                  </p>
                </div>
              ) : (
                filteredRules.map((rule) => {
                  const sourceBadge = formatRuleSourceBadge(rule.source, t);
                  const utilityPct = Math.round(rule.utilityScore * 100);
                  const isEditing = editingRuleId === rule.id;
                  const isBusy = busyId === rule.id;

                  return (
                    <div
                      key={rule.id}
                      data-testid={`playbook-rule-card-${rule.id}`}
                      className={`p-3.5 rounded-xl border transition-colors ${
                        rule.pinned
                          ? 'bg-[#151813] border-[#38bdf8]/35'
                          : 'bg-[#0F181D] border-white/[0.08]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider bg-white/[0.06] text-[#B7C8D1] border border-white/[0.08]">
                            {formatArchetypeLabel(rule.structureArchetype, t)}
                          </span>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium border ${sourceBadge.className}`}
                          >
                            {sourceBadge.label}
                          </span>
                          {rule.evidenceCount > 1 && (
                            <span className="text-[10px] font-mono text-[#7DE3ED]">
                              ×{rule.evidenceCount}{' '}{t('studio:playbook.confirmed')}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={rule.pinned ? 'Unpin rule' : 'Pin rule'}
                            title={
                              rule.pinned
                                ? 'Pinned (protected from auto-pruning)'
                                : 'Pin rule so AI always prioritizes it'
                            }
                            data-testid={`playbook-pin-rule-${rule.id}`}
                            onClick={() => void handlePinRuleClick(rule)}
                            className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[28px] md:min-w-[28px] rounded-md border transition-colors cursor-pointer disabled:opacity-50 ${
                              rule.pinned
                                ? 'bg-[#38bdf8]/20 border-[#38bdf8]/50 text-[#7dd3fc]'
                                : 'bg-white/[0.03] border-white/[0.08] text-[#8CA0AB] hover:text-white hover:border-white/20'
                            }`}
                          >
                            {rule.pinned ? (
                              <PinOff className="w-3.5 h-3.5" />
                            ) : (
                              <Pin className="w-3.5 h-3.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={t('studio:playbook.editRule')}
                            title={t('studio:playbook.editRuleWording')}
                            data-testid={`playbook-edit-rule-${rule.id}`}
                            onClick={() => {
                              setEditingRuleId(rule.id);
                              setEditingRuleText(rule.ruleText);
                            }}
                            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[28px] md:min-w-[28px] rounded-md bg-white/[0.03] border border-white/[0.08] text-[#8CA0AB] hover:text-white hover:border-white/20 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={t('studio:playbook.deleteRule')}
                            title={t('studio:playbook.deleteRulePermanently')}
                            data-testid={`playbook-delete-rule-${rule.id}`}
                            onClick={() => void handleDeleteClick(rule.id, 'rule')}
                            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[28px] md:min-w-[28px] rounded-md bg-white/[0.03] border border-white/[0.08] text-[#8CA0AB] hover:text-rose-300 hover:border-rose-500/40 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            rows={2}
                            value={editingRuleText}
                            onChange={(e) => setEditingRuleText(e.target.value)}
                            data-testid="playbook-edit-rule-input"
                            className="w-full px-3 py-2 rounded-lg bg-[#080E12] border border-[#38bdf8]/50 text-[16px] md:text-xs text-[#F4F8FA] focus:outline-none focus:border-[#38bdf8]"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRuleId(null);
                                setEditingRuleText('');
                              }}
                              className="min-h-[44px] md:min-h-[28px] px-3 rounded-md text-xs text-[#9CB0BB] hover:text-white bg-white/[0.05] cursor-pointer"
                            >
                              {t('studio:playbook.cancel')}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || editingRuleText.trim().length < 6}
                              data-testid="playbook-save-rule-btn"
                              onClick={() => void handleSaveEdit(rule.id)}
                              className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[28px] px-3 rounded-md text-xs font-semibold bg-[#38bdf8] text-[#080C0F] hover:bg-[#38bdf8] disabled:opacity-50 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{t('studio:playbook.save')}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="text-[13px] text-[#EEF4F7] leading-snug break-words">
                            {rule.ruleText}
                          </p>
                          {rule.antiPattern && (
                            <p className="mt-1.5 text-[11px] text-[#8FA4B0] break-words">
                              <span className="text-rose-300/90 font-medium">{t('studio:playbook.avoid')}</span>{' '}
                              {rule.antiPattern}
                            </p>
                          )}
                        </>
                      )}

                      {/* Utility & Retrieval Bar */}
                      <div className="mt-3 flex items-center gap-3">
                        <div className="flex-1 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                          <div
                            style={{ width: `${Math.max(8, Math.min(100, utilityPct))}%` }}
                            className={`h-full rounded-full ${
                              rule.pinned
                                ? 'bg-[#38bdf8]'
                                : utilityPct >= 70
                                  ? 'bg-[#2BB3C0]'
                                  : utilityPct >= 40
                                    ? 'bg-[#38bdf8]/80'
                                    : 'bg-rose-400/80'
                            }`}
                          />
                        </div>
                        <span className="text-[10px] font-mono text-[#7F94A0] shrink-0">
                          {utilityPct}{t('studio:playbook.utility')}{' '}{rule.timesRetrieved}{' '}{t('studio:playbook.uses')}
                        </span>
                      </div>
                    </div>
                  );
                })
              )
            ) : activeTab === 'results' ? (
              resultsAnalytics.loggedCount === 0 ? (
                <div
                  data-testid="playbook-results-empty"
                  className="py-10 px-4 text-center rounded-xl border border-dashed border-white/[0.1] bg-[#0D161B]/60"
                >
                  <BarChart3 className="w-6 h-6 mx-auto text-[#38bdf8]/80 mb-2" />
                  <p className="text-sm font-medium text-[#E9F0F3]">
                    {t('studio:playbook.noPostPublishResultsLoggedYet')}
                  </p>
                  <p className="mt-1 text-xs text-[#8CA0AB] max-w-md mx-auto leading-relaxed">
                    {t('studio:playbook.open')}{' '}<strong className="text-[#E9F0F3]">{t('studio:playbook.planResultsHooks')}</strong>{' '}{t('studio:playbook.toLogA10SecondCheck')}
                  </p>
                </div>
              ) : (
                <div data-testid="playbook-results-panel" className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl bg-[#0F181D] border border-white/[0.08] p-3">
                      <div className="text-[10px] font-mono uppercase text-[#8CA0AB]">{t('studio:playbook.avgViews')}</div>
                      <div className="text-base font-semibold font-mono text-[#F4F8FA] mt-0.5">
                        {resultsAnalytics.avgViews > 0
                          ? formatCompactMetric(resultsAnalytics.avgViews)
                          : '—'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#0F181D] border border-white/[0.08] p-3">
                      <div className="text-[10px] font-mono uppercase text-[#8CA0AB]">{t('studio:playbook.breakouts')}</div>
                      <div className="text-base font-semibold font-mono text-emerald-300 mt-0.5">
                        {resultsAnalytics.breakoutRatePct}% ({resultsAnalytics.breakoutCount})
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#0F181D] border border-white/[0.08] p-3">
                      <div className="text-[10px] font-mono uppercase text-[#8CA0AB]">{t('studio:playbook.followers')}</div>
                      <div className="text-base font-semibold font-mono text-[#7dd3fc] mt-0.5">
                        +{formatCompactMetric(resultsAnalytics.totalFollowers)}
                      </div>
                    </div>
                  </div>

                  {resultsAnalytics.hookLeaderboard.length > 0 && (
                    <div className="rounded-xl bg-[#0F181D] border border-white/[0.08] p-3.5 space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-[#38bdf8]">
                        {t('studio:playbook.topPerformingHookStyles')}
                      </div>
                      {resultsAnalytics.hookLeaderboard.slice(0, 4).map((entry) => (
                        <div
                          key={entry.pattern}
                          className="flex items-center justify-between gap-2 text-xs py-1 border-b border-white/[0.05] last:border-b-0"
                        >
                          <span className="font-medium text-[#EEF4F7] truncate">
                            {entry.pattern}
                          </span>
                          <span className="font-mono text-[11px] text-[#9CB0BB] shrink-0">
                            {entry.avgViews > 0 ? `${formatCompactMetric(entry.avgViews)} avg · ` : ''}
                            {entry.breakoutRatePct}{t('studio:playbook.hit')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {resultsAnalytics.synthesizedTakeaways.length > 0 && (
                    <div className="rounded-xl bg-[#151813] border border-[#38bdf8]/30 p-3.5 space-y-1.5">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-[#7dd3fc]">
                        {t('studio:playbook.activePlaybookSignals')}
                      </div>
                      {resultsAnalytics.synthesizedTakeaways.map((item, idx) => (
                        <p key={idx} className="text-xs text-[#E2E8F0] leading-relaxed">
                          • {item}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )
            ) : exemplars.length === 0 ? (
              <div
                data-testid="playbook-exemplars-empty"
                className="py-10 px-4 text-center rounded-xl border border-dashed border-white/[0.1] bg-[#0D161B]/60"
              >
                <Bookmark className="w-6 h-6 mx-auto text-[#38bdf8]/80 mb-2" />
                <p className="text-sm font-medium text-[#E9F0F3]">{t('studio:playbook.noTopExamplesYet')}</p>
                <p className="mt-1 text-xs text-[#8CA0AB] max-w-md mx-auto leading-relaxed">
                  {t('studio:playbook.click')}{' '}<strong className="text-[#E9F0F3]">{t('studio:playbook.pinAsTopExample')}</strong>{' '}{t('studio:playbook.onAnyScriptYouLoveOr')}{' '}<strong className="text-[#22c55e]">{t('studio:playbook.banger')}</strong>{' '}
                  {t('studio:playbook.inResultsUntestedDraftsAreNever')}
                </p>
              </div>
            ) : (
              exemplars.map((ex) => {
                const badge = formatExemplarSourceBadge(ex.source, t);
                const isBusy = busyId === ex.id;
                return (
                  <div
                    key={ex.id}
                    data-testid={`playbook-exemplar-card-${ex.id}`}
                    className={`p-3.5 rounded-xl border ${
                      ex.pinned
                        ? 'bg-[#151813] border-[#38bdf8]/35'
                        : 'bg-[#0F181D] border-white/[0.08]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider bg-white/[0.06] text-[#B7C8D1] border border-white/[0.08]">
                            {formatArchetypeLabel(ex.structureArchetype, t)}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border ${badge.className}`}
                          >
                            {ex.source === 'banger_result' && <Flame className="w-2.5 h-2.5" />}
                            {badge.label}
                          </span>
                          <span className="text-[10px] font-mono text-[#7F94A0]">
                            {ex.idealLength}
                          </span>
                        </div>
                        <h3 className="text-sm font-semibold text-[#F4F8FA] truncate">
                          {ex.title}
                        </h3>
                        {ex.whyItWorked && (
                          <p className="mt-1 text-xs text-[#9AB0BC] leading-relaxed">
                            {ex.whyItWorked}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {onTogglePinExemplar && (
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={ex.pinned ? 'Unpin exemplar' : 'Pin exemplar'}
                            onClick={() => void onTogglePinExemplar(ex)}
                            className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[28px] md:min-w-[28px] rounded-md border transition-colors cursor-pointer disabled:opacity-50 ${
                              ex.pinned
                                ? 'bg-[#38bdf8]/20 border-[#38bdf8]/50 text-[#7dd3fc]'
                                : 'bg-white/[0.03] border-white/[0.08] text-[#8CA0AB] hover:text-white'
                            }`}
                          >
                            {ex.pinned ? (
                              <PinOff className="w-3.5 h-3.5" />
                            ) : (
                              <Pin className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label={t('studio:playbook.removeGoldenExemplar')}
                          data-testid={`playbook-delete-exemplar-${ex.id}`}
                          onClick={() => void handleDeleteClick(ex.id, 'exemplar')}
                          className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[28px] md:min-w-[28px] rounded-md bg-white/[0.03] border border-white/[0.08] text-[#8CA0AB] hover:text-rose-300 hover:border-rose-500/40 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Compact Beat-by-Beat Cadence Preview */}
                    {ex.beatCadence.length > 0 && (
                      <div className="mt-2.5 pt-2.5 border-t border-white/[0.06] space-y-1.5">
                        {ex.beatCadence.slice(0, 5).map((beat) => (
                          <div
                            key={`${ex.id}-beat-${beat.index}`}
                            className="flex items-start gap-2 text-[11px] leading-snug"
                          >
                            <span className="font-mono text-[10px] text-[#38bdf8] shrink-0 pt-0.5">
                              {beat.index + 1}. {beat.label}:
                            </span>
                            <span className="text-[#C8D6DD] break-words">{beat.excerpt}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
};
