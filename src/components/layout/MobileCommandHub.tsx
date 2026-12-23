import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  AudioWaveform,
  Bookmark,
  Calendar,
  Clapperboard,
  Compass,
  Dna,
  FileText,
  Kanban,
  Layers,
  LayoutGrid,
  Lightbulb,
  MessageSquare,
  Music,
  Palette,
  Radar,
  Repeat,
  ScanEye,
  Scissors,
  Search,
  Settings,
  Sparkles,
  StickyNote,
  Users,
  X,
} from 'lucide-react';
import { MobileSheet } from './MobileSheet';
import {
  getOrganizedToolDirectory,
  WORKSPACE_TOOL_REGISTRY,
  type WorkspaceToolIconKey,
  type WorkspaceToolRegistryItem,
} from './workspaceNavigation';
import type { PersonalHelperBrief } from '../../utils/personalHelperBrief';
import { useLanguage, useRequireNamespace } from '../../i18n/LanguageContext';

const TOOL_ICON_MAP: Record<
  WorkspaceToolIconKey,
  React.ComponentType<{ className?: string }>
> = {
  radar: Radar,
  music: Music,
  sparkles: Sparkles,
  'audio-waveform': AudioWaveform,
  users: Users,
  'scan-eye': ScanEye,
  activity: Activity,
  'file-text': FileText,
  scissors: Scissors,
  palette: Palette,
  layers: Layers,
  clapperboard: Clapperboard,
  repeat: Repeat,
  lightbulb: Lightbulb,
  'layout-grid': LayoutGrid,
  bookmark: Bookmark,
  'sticky-note': StickyNote,
  kanban: Kanban,
  calendar: Calendar,
  'message-square': MessageSquare,
  dna: Dna,
  settings: Settings,
};

export interface MobileCommandHubProps {
  open: boolean;
  onClose: () => void;
  activeSurfaceKey: string;
  onSelectTool: (item: WorkspaceToolRegistryItem) => void;
  advancedMode?: boolean;
  onToggleAdvancedMode?: (next: boolean) => void;
  helperBrief?: PersonalHelperBrief | null;
  onOpenDailyBrief?: () => void;
  onAskHelper?: () => void;
  onQuickNote: () => void;
  onQuickPhotoNote?: () => void;
  onQuickIgStories?: () => void;
  onQuickGuidedScript?: () => void;
  onStartTour?: () => void;
}

/**
 * Clean Mobile All Tools directory driven 100% by `WORKSPACE_TOOL_REGISTRY`.
 * Shows every tool organized by workflow stage with instant search at the top.
 */
export const MobileCommandHub: React.FC<MobileCommandHubProps> = ({
  open,
  onClose,
  activeSurfaceKey,
  onSelectTool,
  advancedMode = true,
  onToggleAdvancedMode,
  helperBrief,
  onOpenDailyBrief,
  onAskHelper,
  onStartTour,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const [query, setQuery] = useState('');

  const groupedTools = useMemo(
    () => getOrganizedToolDirectory(true, query, t),
    [query, t]
  );

  const handleClose = () => {
    setQuery('');
    onClose();
  };

  return (
    <MobileSheet
      open={open}
      onClose={handleClose}
      overlayId="mobile-command-hub"
      testId="mobile-command-hub"
      title={t('workspace:mobileHub.title')}
      subtitle={t('workspace:mobileHub.subtitle')}
      heightMode="tall"
    >
      <div className="space-y-4">
        {/* 1. Non-Autofocused Instant Search (>= 16px to prevent iOS Safari zoom) */}
        <div className="relative">
          <Search
            className="w-4 h-4 text-[#8D99A6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            data-testid="hub-search-input"
            aria-label={t('workspace:mobileHub.searchAria')}
            placeholder={t('workspace:mobileHub.searchPlaceholder')}
            className="w-full min-h-[44px] pl-10 pr-10 rounded-xl bg-[#191a1f] border border-white/[0.10] text-base text-[#f7f8f8] placeholder:text-[#8a8f98] focus:outline-none focus:border-white/[0.22]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('workspace:mobileHub.clearFilterAria')}
              className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-h-[38px] min-w-[38px] rounded-lg text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* 2. Compact 1-Row Daily Plan + Tour + Ask AI Action Bar */}
        {(helperBrief && (onOpenDailyBrief || onAskHelper)) || onStartTour ? (
          <div
            data-testid="hub-helper-brief-card"
            className="flex items-center gap-2"
          >
            {helperBrief && onOpenDailyBrief && (
              <button
                type="button"
                data-testid="hub-open-daily-brief-btn"
                onClick={() => {
                  handleClose();
                  onOpenDailyBrief();
                }}
                className="flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-2.5 rounded-xl bg-[#191a1f] hover:bg-white/[0.08] border border-white/[0.10] text-xs font-semibold text-[#f7f8f8] cursor-pointer transition-colors"
              >
                <span className="h-2 w-2 rounded-full bg-[#38bdf8] shrink-0" />
                <span className="truncate">{t('workspace:mobileHub.todaysPlan')}</span>
                {helperBrief.badgeCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#38bdf8]/12 border border-[#38bdf8]/30 font-mono text-[10px] font-semibold text-[#38bdf8]">
                    {helperBrief.badgeCount}
                  </span>
                )}
              </button>
            )}
            {onStartTour && (
              <button
                type="button"
                data-testid="hub-start-tour-btn"
                onClick={() => {
                  handleClose();
                  onStartTour();
                }}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-xl bg-[#191a1f] hover:bg-white/[0.08] border border-white/[0.10] text-xs font-semibold text-[#d0d6e0] cursor-pointer transition-colors shrink-0"
              >
                <Compass className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                <span>{t('workspace:mobileHub.tour')}</span>
              </button>
            )}
            {helperBrief && onAskHelper && (
              <button
                type="button"
                data-testid="hub-ask-helper-btn"
                onClick={() => {
                  handleClose();
                  onAskHelper();
                }}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-xs font-semibold text-[#08090a] cursor-pointer transition-colors shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6] shrink-0" />
                <span>{t('workspace:mobileHub.askAi')}</span>
              </button>
            )}
          </div>
        ) : null}

        {/* 2b. Quick Pro Studios 1-Tap Launch Grid (mobile power-user shortcuts) */}
        {!query.trim() && (
          <div data-testid="mobile-pro-quick-studios" className="space-y-1.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#8D99A6] px-0.5">
              {t('workspace:mobileHub.proPowerStudios')}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {([
                'video-editor',
                'calendar',
                'pulse',
                'aiboard',
                'video-analyzer',
                'content-studio',
                'carousels',
                'storyboard',
                'dm-inbox',
              ] as const)
                .map((id) => WORKSPACE_TOOL_REGISTRY.find((item) => item.id === id))
                .filter((item): item is WorkspaceToolRegistryItem => Boolean(item))
                .map((item) => {
                  const Icon = TOOL_ICON_MAP[item.icon] || LayoutGrid;
                  const isActive = activeSurfaceKey === item.surfaceKey;
                  const localizedLabel =
                    item.id === 'calendar'
                      ? t('workspace:mobileHub.quickCalendar')
                      : item.id === 'pulse'
                        ? t('workspace:mobileHub.quickPulse')
                        : t(`workspace:nav.tools.${item.id}.label`, undefined, item.label);
                  return (
                    <button
                      key={`quick-${item.id}`}
                      type="button"
                      data-testid={`mobile-pro-quick-${item.id}`}
                      onClick={() => {
                        handleClose();
                        onSelectTool(item);
                      }}
                      className={`flex flex-col items-center justify-center gap-1 min-h-[60px] px-2 py-2 rounded-xl border text-center transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#38bdf8]/12 border-[#38bdf8]/35 text-[#f7f8f8]'
                          : 'bg-[#111215] border-white/[0.09] hover:border-white/[0.18] hover:bg-[#191a1f] text-[#d0d6e0]'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#38bdf8]' : 'text-[#d0d6e0]'}`} aria-hidden="true" />
                      <span className="text-[11px] font-medium leading-tight line-clamp-1">
                        {localizedLabel}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        )}

        {/* 3. Featured Standalone Video Editor Card (shown in Compact Core Loop mode where Pro Quick Grid is hidden or compact) */}
        {!query.trim() && !advancedMode &&
          (() => {
            const videoEditorTool = WORKSPACE_TOOL_REGISTRY.find(
              (t) => t.id === 'video-editor'
            );
            if (!videoEditorTool) return null;
            const isEditorActive = activeSurfaceKey === 'video-editor';
            return (
              <button
                type="button"
                data-testid="hub-featured-video-editor-card"
                onClick={() => {
                  handleClose();
                  onSelectTool(videoEditorTool);
                }}
                className={`w-full flex items-center gap-3.5 min-h-[60px] p-3.5 rounded-2xl border text-left cursor-pointer transition-colors ${
                  isEditorActive
                    ? 'bg-[#38bdf8]/12 border-[#38bdf8]/40'
                    : 'bg-[#111215] border-white/[0.10] hover:border-white/[0.20] hover:bg-[#191a1f]'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-[#191a1f] border border-white/[0.10] flex items-center justify-center text-[#f7f8f8] shrink-0">
                  <Scissors className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13.5px] font-semibold text-[#f7f8f8]">
                      {t('workspace:mobileHub.videoEditorTitle')}
                    </span>
                    <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[#38bdf8]">
                      {t('workspace:mobileHub.roughCutStudioBadge')}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#8a8f98] truncate mt-0.5">
                    {t('workspace:mobileHub.videoEditorDesc')}
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-[#8a8f98] shrink-0" />
              </button>
            );
          })()}

        {/* 4. Categorized All Tools Directory */}
        {groupedTools.length === 0 ? (
          <div className="rounded-2xl bg-[#0B0E11]/70 border border-white/[0.06] px-4 py-6 text-center text-xs text-[#8D99A6]">
            {t('workspace:mobileHub.noToolsMatch', { query })}
          </div>
        ) : (
          <div className="space-y-4">
            {groupedTools.map((bucket) => (
              <section
                key={bucket.group}
                aria-label={t('workspace:mobileHub.groupAria', { label: bucket.label })}
                className="space-y-1.5"
              >
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8D99A6] px-0.5">
                  {bucket.label}
                </div>
                <div className="space-y-1.5">
                  {bucket.items.map((item) => {
                    const Icon = TOOL_ICON_MAP[item.icon] || LayoutGrid;
                    const isActive =
                      !item.actionType && item.surfaceKey === activeSurfaceKey;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`hub-tool-${item.id}`}
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => {
                          if (
                            item.advancedOnly &&
                            !advancedMode &&
                            onToggleAdvancedMode
                          ) {
                            onToggleAdvancedMode(true);
                          }
                          handleClose();
                          onSelectTool(item);
                        }}
                        className={`w-full flex items-center gap-3 min-h-[52px] px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#38bdf8]/12 border-[#38bdf8]/35 text-[#f7f8f8]'
                            : 'bg-[#111215] border-white/[0.09] hover:border-white/[0.18] hover:bg-[#191a1f] text-[#f7f8f8]'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-[#ffffff] text-[#08090a]'
                              : 'bg-[#191a1f] border border-white/[0.09] text-[#d0d6e0]'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[13.5px] font-semibold tracking-tight truncate">
                              {item.label}
                            </span>
                            {isActive && (
                              <span className="text-[11px] font-medium text-[#38bdf8] shrink-0">
                                {t('workspace:mobileHub.activeSuffix')}
                              </span>
                            )}
                          </div>
                          <p className="text-[11.5px] text-[#94A3B8] truncate mt-0.5">
                            {item.description}
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-[#64748B] shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}

        {/* 5. Extra Top-Bar Tabs Preference */}
        {onToggleAdvancedMode && (
          <button
            type="button"
            role="switch"
            aria-checked={advancedMode}
            data-testid="hub-advanced-mode-toggle"
            onClick={() => onToggleAdvancedMode(!advancedMode)}
            className="w-full flex items-center justify-between gap-3 min-h-[52px] px-3.5 py-2.5 rounded-xl bg-[#111215] border border-white/[0.09] text-left cursor-pointer transition-colors hover:border-white/[0.18]"
          >
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[#f7f8f8]">
                {t('workspace:mobileHub.extraTabsTitle')}
              </div>
              <p className="text-[11.5px] text-[#8a8f98] truncate">
                {advancedMode
                  ? t('workspace:mobileHub.extraTabsOnDesc')
                  : t('workspace:mobileHub.extraTabsOffDesc')}
              </p>
            </div>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                advancedMode ? 'bg-[#22c55e]' : 'bg-[#2a2c34]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-[#08090a] transition-transform ${
                  advancedMode ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </span>
          </button>
        )}
      </div>
    </MobileSheet>
  );
};
