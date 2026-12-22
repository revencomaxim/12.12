import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  Compass,
  Layers,
  Sparkles,
} from 'lucide-react';
import { LAYER_CLASS } from '../../utils/layerScale';
import { useLinkedAgentAssets, type MobileOpenSheetId } from '../../utils/ecosystemBus';
import { useScrollRevealHeader } from '../../hooks/useScrollRevealHeader';
import {
  EXPLORE_SUB_VIEWS,
  getStyleSubViews,
  PROJECTS_SUB_VIEWS,
  resolveCanonicalSurfaceKey,
  resolveTopDestination,
  SECTION_TITLES,
  TOP_DESTINATIONS,
  type DestinationSubViewDescriptor,
  type TopDestinationId,
  type WorkspaceSection,
  type WorkspaceSubTab,
  type WorkspaceSubTabMap,
  type WorkspaceToolRegistryItem,
} from './workspaceNavigation';
import { FloatingNavDock } from './FloatingNavDock';
import { MobileCommandHub } from './MobileCommandHub';
import { MobileQuickCreateSheet } from './MobileQuickCreateSheet';
import {
  PersonalHelperMobileSheet,
  PersonalHelperPill,
  type PersonalHelperPillProps,
} from './PersonalHelperPill';
import { SectionErrorBoundary } from '../ErrorBoundary';
import type { FloatingDockItemId } from './floatingDockUtils';
import { isAdminUser } from '../../utils/adminAccess';
import { resolveDiscoverNavTapAction } from '../../utils/videoRadarScrollUtils';
import { HeaderCreditPill } from '../HeaderCreditPill';
import { WorkspaceTooltipGuidePopover } from './WorkspaceTooltipGuide';
import {
  readToolHintsEnabled,
  readTourCompletionStatus,
  writeToolHintsEnabled,
} from '../../utils/newcomerGuideModel';

export interface WorkspaceShellProps {
  activeSection: WorkspaceSection;
  activeSubTabs: WorkspaceSubTabMap;
  onSelectSection: (section: WorkspaceSection) => void;
  onSelectSubTab: (section: WorkspaceSection, subTab: WorkspaceSubTab) => void;
  onSelectDestination?: (destination: TopDestinationId) => void;
  onNewReel?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenPlanUsage?: () => void;
  onSelectDockItem?: (id: FloatingDockItemId) => void;
  onBrandLogoClick?: () => void;
  onRequestFreshRadarReset?: () => void;
  discoverTrackedMode?: 'creators' | 'my-channel';
  discoverSoundsMode?: 'library' | 'sfx-vault' | 'sound-lab';
  studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
  pipelineMode?: 'shoot-board' | 'timeline';
  isAdmin?: boolean;
  advancedMode?: boolean;
  onToggleAdvancedMode?: (next: boolean) => void;
  onOpenQuickNote: () => void;
  onOpenQuickIgStories?: () => void;
  onOpenImageNoteCapture?: () => void;
  onOpenGuidedScript?: () => void;
  onOpenVideoEditor?: () => void;
  onCreateNewBoard?: () => void;
  onSelectHubTool?: (item: WorkspaceToolRegistryItem) => void;
  onToggleAiAgent: () => void;
  onOpenQuickJump?: () => void;
  aiAgentOpen: boolean;
  hideAiAgentTrigger?: boolean;
  hideMobileBottomNav?: boolean;
  hideProjectSubNav?: boolean;
  fullViewportContent?: boolean;
  fullBleedDesktopCanvas?: boolean;
  resetHeaderKey?: string;
  creatorHandle?: string | null;
  creatorDisplayName?: string | null;
  userEmail?: string | null;
  isGuestSession?: boolean;
  scriptsCount?: number;
  guestRemainingMs?: number | null;
  cloudSynced?: boolean;
  pendingCloudSyncCount?: number;
  onRetryCloudSync?: () => void;
  onSignIn?: () => void;
  onSignOut?: () => void;
  onExitGuest?: () => void;
  onOpenSettings?: () => void;
  onStartProductTour?: () => void;
  dueReminderCount?: number;
  reminderSlot?: React.ReactNode;
  desktopHelperSlot?: React.ReactNode;
  mobileHelperProps?: PersonalHelperPillProps | null;
  mobileSheetDismissNonce?: number;
  onActiveMobileSheetChange?: (sheet: MobileOpenSheetId) => void;
  banners?: React.ReactNode;
  videoRadarSlot: React.ReactNode;
  children: React.ReactNode;
}

const MOBILE_DESTINATIONS: ReadonlyArray<{
  id: TopDestinationId;
  label: string;
  icon: React.ComponentType<{ className?: string }> | null;
}> = [
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'projects', label: 'Projects', icon: Layers },
  { id: 'insights', label: 'Insights', icon: BarChart3 },
  { id: 'style', label: 'Style', icon: null },
];

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  activeSection,
  activeSubTabs,
  onSelectSection,
  onSelectSubTab,
  onSelectDestination,
  onNewReel,
  onOpenCommandPalette,
  onOpenPlanUsage,
  onBrandLogoClick,
  onRequestFreshRadarReset,
  discoverTrackedMode = 'creators',
  discoverSoundsMode = 'library',
  studioScriptsMode = 'scripts',
  pipelineMode = 'shoot-board',
  isAdmin: isAdminProp,
  advancedMode = true,
  onToggleAdvancedMode,
  onOpenQuickNote,
  onOpenQuickIgStories,
  onOpenImageNoteCapture,
  onOpenGuidedScript,
  onOpenVideoEditor,
  onCreateNewBoard,
  onSelectHubTool,
  onToggleAiAgent,
  onOpenQuickJump,
  aiAgentOpen,
  hideAiAgentTrigger = false,
  hideMobileBottomNav = false,
  hideProjectSubNav = false,
  fullViewportContent = false,
  fullBleedDesktopCanvas = false,
  resetHeaderKey,
  creatorHandle,
  creatorDisplayName,
  userEmail,
  isGuestSession = false,
  onSignIn,
  onSignOut,
  onOpenSettings,
  onStartProductTour,
  reminderSlot,
  desktopHelperSlot,
  mobileHelperProps,
  mobileSheetDismissNonce = 0,
  onActiveMobileSheetChange,
  banners,
  videoRadarSlot,
  children,
}) => {
  const [mobileGuideOpen, setMobileGuideOpen] = useState(false);
  const [mobileHubOpen, setMobileHubOpen] = useState(false);
  const [mobileHelperSheetOpen, setMobileHelperSheetOpen] = useState(false);
  const [mobileQuickCreateOpen, setMobileQuickCreateOpen] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [toolHintsEnabled, setToolHintsEnabled] = useState<boolean>(() => readToolHintsEnabled());
  const [tourStatus, setTourStatus] = useState(() => readTourCompletionStatus());

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const contentWrapperRef = useRef<HTMLDivElement | null>(null);
  const lastHeaderHeightRef = useRef<number>(64);

  const handleToggleToolHints = (next: boolean) => {
    setToolHintsEnabled(next);
    writeToolHintsEnabled(next);
  };

  const handleLaunchTour = () => {
    setMobileGuideOpen(false);
    setMobileHubOpen(false);
    setTourStatus('completed');
    onStartProductTour?.();
  };

  useEffect(() => {
    if (mobileSheetDismissNonce <= 0) return;
    setMobileHubOpen(false);
    setMobileHelperSheetOpen(false);
    setMobileQuickCreateOpen(false);
    setMobileGuideOpen(false);
  }, [mobileSheetDismissNonce]);

  useEffect(() => {
    if (!onActiveMobileSheetChange) return;
    const activeSheet: MobileOpenSheetId = mobileHelperSheetOpen
      ? 'personal-helper'
      : mobileHubOpen
        ? 'command-hub'
        : mobileQuickCreateOpen
          ? 'quick-create'
          : null;
    onActiveMobileSheetChange(activeSheet);
  }, [
    mobileHubOpen,
    mobileHelperSheetOpen,
    mobileQuickCreateOpen,
    onActiveMobileSheetChange,
  ]);

  const linkedAssetsCount = useLinkedAgentAssets().length;
  const resolvedIsAdmin = isAdminProp ?? isAdminUser(userEmail);
  const currentSubTabId = activeSubTabs[activeSection];
  const sectionMeta = SECTION_TITLES[activeSection];

  const activeDestination = useMemo(
    () =>
      resolveTopDestination({
        activeSection,
        activeSubTabs,
        discoverTrackedMode,
      }),
    [activeSection, activeSubTabs, discoverTrackedMode]
  );

  const destinationMeta = useMemo(
    () => TOP_DESTINATIONS.find((d) => d.id === activeDestination) ?? TOP_DESTINATIONS[0],
    [activeDestination]
  );

  const destinationSubViews: readonly DestinationSubViewDescriptor[] = useMemo(() => {
    if (activeDestination === 'explore') return EXPLORE_SUB_VIEWS;
    if (activeDestination === 'projects') {
      return hideProjectSubNav ? [] : PROJECTS_SUB_VIEWS;
    }
    if (activeDestination === 'style') return getStyleSubViews(resolvedIsAdmin);
    return [];
  }, [activeDestination, resolvedIsAdmin, hideProjectSubNav]);

  const isSubViewActive = (view: DestinationSubViewDescriptor): boolean => {
    if (view.section === 'video-editor') {
      return activeSection === 'video-editor';
    }
    return activeSection === view.section && activeSubTabs[view.section] === view.subTab;
  };

  const activeSurfaceKey = useMemo(
    () =>
      resolveCanonicalSurfaceKey({
        activeSection,
        activeSubTabs,
        discoverTrackedMode,
        discoverSoundsMode,
        studioScriptsMode,
        pipelineMode,
      }),
    [
      activeSection,
      activeSubTabs,
      discoverTrackedMode,
      discoverSoundsMode,
      studioScriptsMode,
      pipelineMode,
    ]
  );

  const isVideoRadarVisible =
    activeSection === 'discover' && activeSubTabs.discover === 'videoradar';
  const isScriptActive =
    activeSection === 'studio' && activeSubTabs.studio === 'scripts';
  const showInYourStyleChip = activeDestination === 'explore' || isScriptActive;
  const shiftForRightAgentDrawer = aiAgentOpen && !fullBleedDesktopCanvas;

  const handleSelectTopDestination = (dest: TopDestinationId) => {
    if (onSelectDestination) {
      onSelectDestination(dest);
      return;
    }
    if (dest === 'explore') {
      onSelectSubTab('discover', 'videoradar');
    } else if (dest === 'projects') {
      onSelectSubTab('studio', 'scripts');
    } else if (dest === 'insights') {
      onSelectSubTab('discover', 'tracked');
    } else {
      onSelectSubTab('dna', 'profile');
    }
  };

  const handleNewReelAction = () => {
    if (onNewReel) {
      onNewReel();
      return;
    }
    if (onOpenGuidedScript) {
      onOpenGuidedScript();
      return;
    }
    onSelectSubTab('studio', 'scripts');
  };

  const handleOpenPalette = () => {
    if (onOpenCommandPalette) {
      onOpenCommandPalette();
      return;
    }
    onOpenQuickJump?.();
  };

  const triggerBrandLogoReset = () => {
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    if (onBrandLogoClick) {
      onBrandLogoClick();
    } else {
      onSelectSection('discover');
      onSelectSubTab('discover', 'videoradar');
      onRequestFreshRadarReset?.();
    }
  };

  const handleDiscoverTabPress = (isMobileBottomNav: boolean) => {
    const scrollTop = scrollContainerRef.current?.scrollTop ?? 0;
    const action = resolveDiscoverNavTapAction({
      isOnVideoRadar: isVideoRadarVisible,
      scrollTop,
    });
    if (action === 'scroll_top') {
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (action === 'fresh_reset') {
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      onRequestFreshRadarReset?.();
      return;
    }
    if (!isMobileBottomNav && onSelectDestination) {
      onSelectDestination('explore');
      return;
    }
    if (activeSection === 'discover' && currentSubTabId !== 'videoradar') {
      onSelectSubTab('discover', 'videoradar');
    } else {
      handleSelectTopDestination('explore');
    }
  };

  const headerResetCompositeKey = `${activeSection}:${currentSubTabId}:${fullViewportContent ? '1' : '0'}:${resetHeaderKey || ''}`;
  const { resetHeaderVisibility } = useScrollRevealHeader({
    scrollContainerRef,
    headerRef,
    contentWrapperRef,
    resetKey: headerResetCompositeKey,
    disabled: false,
  });

  // Measure upper header height into a CSS variable without triggering React re-renders
  useEffect(() => {
    const headerEl = headerRef.current;
    if (!headerEl) return;

    const updateHeight = () => {
      const nextH = Math.round(headerEl.offsetHeight);
      if (nextH > 0 && nextH !== lastHeaderHeightRef.current) {
        lastHeaderHeightRef.current = nextH;
        contentWrapperRef.current?.style.setProperty('--workspace-header-h', `${nextH}px`);
      } else if (
        nextH > 0 &&
        contentWrapperRef.current &&
        !contentWrapperRef.current.style.getPropertyValue('--workspace-header-h')
      ) {
        contentWrapperRef.current.style.setProperty('--workspace-header-h', `${nextH}px`);
      }
    };

    updateHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateHeight);
    ro.observe(headerEl);
    return () => ro.disconnect();
  }, [activeDestination, destinationSubViews.length, fullViewportContent]);

  // Preserve & restore Explore (VideoRadar) scrollTop across display:none tab switches
  const prevWasVideoRadarRef = useRef<boolean>(isVideoRadarVisible);
  const isVideoRadarVisibleRef = useRef<boolean>(isVideoRadarVisible);
  isVideoRadarVisibleRef.current = isVideoRadarVisible;
  const savedVideoRadarScrollTopRef = useRef<number>(0);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const onScroll = () => {
      if (!isVideoRadarVisibleRef.current) return;
      const slot = el.querySelector<HTMLElement>('[data-testid="persistent-videoradar-slot"]');
      if (slot && (slot.classList.contains('hidden') || getComputedStyle(slot).display === 'none')) {
        return;
      }
      savedVideoRadarScrollTopRef.current = Math.max(0, Math.round(el.scrollTop));
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    const wasVisible = prevWasVideoRadarRef.current;
    prevWasVideoRadarRef.current = isVideoRadarVisible;

    if (!el) return;

    if (wasVisible && !isVideoRadarVisible) {
      resetHeaderVisibility(180);
      el.scrollTop = 0;
    } else if (!wasVisible && isVideoRadarVisible) {
      resetHeaderVisibility(200);
      const targetTop = savedVideoRadarScrollTopRef.current;
      if (targetTop > 0 && typeof window !== 'undefined') {
        let raf2Id = 0;
        let snapRestoreRafId = 0;
        const restore = () => {
          const currentEl = scrollContainerRef.current;
          if (!currentEl || !isVideoRadarVisibleRef.current) return;
          currentEl.style.scrollSnapType = 'none';
          currentEl.scrollTop = targetTop;
          if (snapRestoreRafId) window.cancelAnimationFrame(snapRestoreRafId);
          snapRestoreRafId = window.requestAnimationFrame(() => {
            snapRestoreRafId = 0;
            const elAfter = scrollContainerRef.current;
            if (elAfter) {
              elAfter.style.scrollSnapType = '';
            }
          });
        };
        const raf1Id = window.requestAnimationFrame(() => {
          raf2Id = window.requestAnimationFrame(restore);
        });
        const timerId = window.setTimeout(restore, 90);
        return () => {
          window.cancelAnimationFrame(raf1Id);
          if (raf2Id) window.cancelAnimationFrame(raf2Id);
          if (snapRestoreRafId) window.cancelAnimationFrame(snapRestoreRafId);
          window.clearTimeout(timerId);
          const currentEl = scrollContainerRef.current;
          if (currentEl) {
            currentEl.style.scrollSnapType = '';
          }
        };
      }
    } else if (!isVideoRadarVisible) {
      resetHeaderVisibility(160);
      el.scrollTop = 0;
    }
  }, [isVideoRadarVisible, activeSection, currentSubTabId, resetHeaderVisibility]);

  const userInitial =
    (creatorDisplayName || creatorHandle || userEmail || 'Y')
      .replace(/^@/, '')
      .trim()
      .charAt(0)
      .toUpperCase() || 'Y';

  const desktopHeaderBar = (
    <header className="hidden md:flex relative items-center justify-between gap-3 h-16 w-full px-5 border-b border-white/[0.08] bg-[#08090a]/92 backdrop-blur-md">
      {/* Left: Contextual Segmented Sub-Nav OR Insights Title */}
      <div className="flex items-center gap-2.5 min-w-0">
        {destinationSubViews.length > 0 ? (
          <div
            role="tablist"
            aria-label={`${destinationMeta.label} views`}
            data-testid="desktop-floating-subtabs"
            className="inline-flex items-center gap-1 max-w-full overflow-x-auto scrollbar-none rounded-xl bg-[#111215] border border-white/[0.09] p-1"
          >
            {destinationSubViews.map((tab) => {
              const isActive = isSubViewActive(tab);
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`subtab-${activeDestination}-${tab.id}`}
                  onClick={() => onSelectSubTab(tab.section, tab.subTab)}
                  className={`min-h-[34px] px-3.5 py-1.5 rounded-lg text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150 ${
                    isActive
                      ? 'bg-[#191a1f] border border-white/[0.14] text-[#f7f8f8] font-semibold'
                      : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.04] font-medium'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        ) : (
          <div
            data-testid="desktop-floating-section-pill"
            className="inline-flex items-center gap-2.5 min-w-0"
          >
            <h2 className="text-sm font-semibold tracking-tight text-[#f7f8f8] whitespace-nowrap">
              {destinationMeta.label}
            </h2>
            <span className="text-xs text-[#8a8f98] truncate hidden lg:inline">
              {destinationMeta.subtitle}
            </span>
          </div>
        )}

        {showInYourStyleChip && (
          <button
            type="button"
            data-testid="desktop-in-your-style-chip"
            onClick={() => handleSelectTopDestination('style')}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full bg-[#111215] border border-[#22c55e]/30 hover:border-[#22c55e]/55 text-[11.5px] font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Check className="w-3 h-3 text-[#22c55e] shrink-0" aria-hidden="true" />
            <span>In Your Style</span>
          </button>
        )}
      </div>

      {/* Right: Calm Utility Cluster */}
      <div className="flex items-center gap-2 shrink-0">
        {mobileHelperProps ? (
          <div data-testid="desktop-personal-helper-slot" className="shrink-0">
            <PersonalHelperPill {...mobileHelperProps} compact />
          </div>
        ) : desktopHelperSlot ? (
          <div data-testid="desktop-personal-helper-slot" className="shrink-0">
            {desktopHelperSlot}
          </div>
        ) : null}

        <HeaderCreditPill
          onOpenPlanUsage={() => {
            if (onOpenPlanUsage) onOpenPlanUsage();
            else onSelectSubTab('dna', 'usage');
          }}
        />

        {!hideAiAgentTrigger && (
          <button
            type="button"
            data-testid="global-ai-agent-btn"
            onClick={onToggleAiAgent}
            aria-label={aiAgentOpen ? 'Close AI Coach' : 'Open AI Coach'}
            aria-pressed={aiAgentOpen}
            className={`relative inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-semibold cursor-pointer transition-colors duration-150 ease-out whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 ${
              aiAgentOpen
                ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a]'
                : 'bg-[#191a1f] border-white/[0.12] text-[#f7f8f8] hover:border-white/[0.22]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden lg:inline">AI Coach</span>
            <span className="lg:hidden">AI</span>
            {linkedAssetsCount > 0 && (
              <span
                className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full font-mono text-[10px] font-semibold tabular-nums ${
                  aiAgentOpen
                    ? 'bg-[#08090a] text-[#ffffff]'
                    : 'bg-[#ffffff] text-[#08090a]'
                }`}
              >
                {linkedAssetsCount}
              </span>
            )}
          </button>
        )}
      </div>
    </header>
  );

  return (
    <div
      id="studio-tour-camera-stage"
      style={{ ['--bottom-nav-height' as string]: '64px' }}
      className="h-[100dvh] overflow-hidden relative flex w-full max-w-full bg-[#08090a] text-[#f7f8f8]"
    >
      {/* DESKTOP 4-DESTINATION LEFT SIDEBAR (>= 768px) */}
      <FloatingNavDock
        activeDestination={activeDestination}
        onSelectDestination={(dest) => {
          if (dest === 'explore') {
            handleDiscoverTabPress(false);
          } else {
            handleSelectTopDestination(dest);
          }
        }}
        onNewReel={handleNewReelAction}
        onOpenCommandPalette={handleOpenPalette}
        onOpenPlanBilling={() => {
          if (onOpenPlanUsage) onOpenPlanUsage();
          else onSelectSubTab('dna', 'usage');
        }}
        onOpenSettings={onOpenSettings}
        onSignOut={onSignOut}
        onSignIn={onSignIn}
        creatorDisplayName={creatorDisplayName}
        creatorHandle={creatorHandle}
        userEmail={userEmail}
        isGuestSession={isGuestSession}
        collapsed={railCollapsed}
        onToggleCollapsed={() => setRailCollapsed((prev) => !prev)}
      />

      {/* MAIN CONTENT COLUMN & SINGLE UNIFIED SCROLL CONTAINER */}
      <div className="flex-1 min-w-0 h-[100dvh] relative flex flex-col overflow-hidden">
        {!fullBleedDesktopCanvas && (
          <div
            data-testid="desktop-docked-header"
            className={`hidden md:block shrink-0 relative ${LAYER_CLASS.APP_CHROME}`}
          >
            {desktopHeaderBar}
          </div>
        )}

        <div
          ref={scrollContainerRef}
          data-workspace-scroll-container="true"
          className={
            fullViewportContent
              ? 'flex-1 min-h-0 flex flex-col overflow-hidden overscroll-y-none relative'
              : `flex-1 min-h-0 overflow-y-auto overflow-x-clip overscroll-y-none [overflow-anchor:none] relative ${
                  isVideoRadarVisible
                    ? 'max-md:snap-y max-md:snap-mandatory md:snap-none max-md:scroll-pt-[calc(env(safe-area-inset-top,0px)+12px)] max-md:scroll-pb-[calc(var(--bottom-nav-height,64px)+env(safe-area-inset-bottom,0px)+12px)] [-webkit-overflow-scrolling:touch]'
                    : ''
                }`
          }
        >
          {/* Stop 0 Top Anchor (Mobile Explore -> For You only) */}
          {isVideoRadarVisible && !fullViewportContent && (
            <div
              aria-hidden="true"
              data-testid="videoradar-top-snap-anchor"
              className="h-px -mb-px w-full shrink-0 pointer-events-none max-md:snap-start md:snap-none"
            />
          )}

          {/* MOBILE UPPER HEADER & SUB-TAB BAR */}
          <div
            ref={headerRef}
            data-testid="workspace-scroll-reveal-header"
            data-header-hidden="false"
            className={`${
              fullViewportContent ? 'absolute top-0 inset-x-0' : 'sticky top-0'
            } ${!fullBleedDesktopCanvas ? 'md:hidden ' : ''}${LAYER_CLASS.APP_CHROME} shrink-0 bg-[#08090a]/92 backdrop-blur-md border-b border-white/[0.08] md:bg-transparent md:backdrop-blur-none md:border-b-0 transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none will-change-transform translate-y-0 opacity-100 pointer-events-auto data-[header-hidden=true]:-translate-y-full data-[header-hidden=true]:opacity-0 data-[header-hidden=true]:pointer-events-none`}
          >
            {fullBleedDesktopCanvas ? desktopHeaderBar : null}

            <header className="md:hidden pt-[env(safe-area-inset-top,0px)]">
              <div className="min-h-[54px] px-3 flex items-center justify-between gap-2 min-w-0">
                <button
                  type="button"
                  data-testid="mobile-brand-pill"
                  onClick={triggerBrandLogoReset}
                  aria-label="YouTuMax — Go to Explore"
                  className="flex items-center gap-2 min-w-0 min-h-[44px] pr-1 rounded-lg text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70"
                >
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.12] bg-[#191a1f] shrink-0">
                    <svg
                      className="h-3.5 w-3.5 text-[#f7f8f8]"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M4 8V5a1 1 0 0 1 1-1h3" />
                      <path d="M20 8V5a1 1 0 0 0-1-1h-3" />
                      <path d="M4 16v3a1 1 0 0 0 1 1h3" />
                      <path d="M20 16v3a1 1 0 0 1-1 1h-3" />
                      <circle cx="12" cy="12" r="2.2" fill="#7c3aed" stroke="none" />
                    </svg>
                  </div>
                  <span className="text-[14px] font-semibold tracking-tight text-[#f7f8f8] whitespace-nowrap truncate">
                    {destinationMeta.label}
                  </span>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {activeDestination === 'projects' && (
                    <button
                      type="button"
                      data-testid="mobile-projects-new-btn"
                      onClick={handleNewReelAction}
                      className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-xl bg-[#ffffff] text-[#08090a] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <span>+ New</span>
                    </button>
                  )}

                  {showInYourStyleChip && (
                    <button
                      type="button"
                      data-testid="mobile-in-your-style-chip"
                      onClick={() => handleSelectTopDestination('style')}
                      className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-xl bg-[#111215] border border-[#22c55e]/30 text-[11px] font-medium text-[#d0d6e0] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Check className="w-3 h-3 text-[#22c55e] shrink-0" aria-hidden="true" />
                      <span>In Your Style</span>
                    </button>
                  )}

                  <HeaderCreditPill
                    compact
                    onOpenPlanUsage={() => {
                      setMobileHubOpen(false);
                      setMobileHelperSheetOpen(false);
                      setMobileQuickCreateOpen(false);
                      setMobileGuideOpen(false);
                      if (onOpenPlanUsage) onOpenPlanUsage();
                      else onSelectSubTab('dna', 'usage');
                    }}
                  />
                </div>
              </div>

              {destinationSubViews.length > 0 && (
                <div
                  role="tablist"
                  aria-label={`${destinationMeta.label} sub-navigation`}
                  className="flex items-center gap-1.5 overflow-x-auto scrollbar-none px-3 pb-2 pt-0.5"
                >
                  {destinationSubViews.map((tab) => {
                    const isActive = isSubViewActive(tab);
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        data-testid={`mobile-subtab-${activeDestination}-${tab.id}`}
                        onClick={() => onSelectSubTab(tab.section, tab.subTab)}
                        className={`min-h-[44px] px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#191a1f] border-white/[0.16] text-[#f7f8f8] font-semibold'
                            : 'bg-[#111215] border-white/[0.08] text-[#8a8f98] font-medium'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </header>

            {reminderSlot && (
              <div className="md:hidden pointer-events-auto">
                {reminderSlot}
              </div>
            )}
          </div>

          {/* System / Sync Banners + Main Viewport Stage */}
          <div
            ref={contentWrapperRef}
            data-header-hidden="false"
            data-fullbleed-canvas={fullBleedDesktopCanvas ? 'true' : 'false'}
            data-agent-drawer-open={shiftForRightAgentDrawer ? 'true' : 'false'}
            className={
              fullBleedDesktopCanvas
                ? 'flex-1 min-h-0 flex flex-col overflow-hidden pt-[var(--workspace-header-h,64px)] md:pt-0 md:px-0 data-[header-hidden=true]:pt-0 transition-[padding-top] duration-200 ease-out motion-reduce:transition-none'
                : fullViewportContent
                  ? `flex-1 min-h-0 flex flex-col overflow-hidden max-md:pt-[var(--workspace-header-h,64px)] max-md:data-[header-hidden=true]:pt-0 transition-[padding] duration-200 ease-out motion-reduce:transition-none ${
                      shiftForRightAgentDrawer ? 'md:pr-[444px]' : ''
                    }`
                  : `min-w-0 flex flex-col transition-[padding] duration-200 ease-out motion-reduce:transition-none ${
                      shiftForRightAgentDrawer ? 'md:pr-[444px]' : ''
                    }`
            }
          >
            {banners}

            <div
              id="studio-tour-content-stage"
              className={
                fullViewportContent
                  ? `relative flex-1 min-h-0 flex flex-col overflow-hidden ${
                      hideMobileBottomNav
                        ? 'pb-0'
                        : 'pb-[calc(72px+env(safe-area-inset-bottom))] md:pb-0'
                    }`
                  : `relative flex-1 min-w-0 ${
                      hideMobileBottomNav
                        ? 'pb-0 md:pb-6'
                        : 'pb-[calc(76px+env(safe-area-inset-bottom))] md:pb-6'
                    }`
              }
            >
              {/* Persistent Explore (VideoRadar) Mount — zero lost scroll / zero extra API calls */}
              <div
                data-testid="persistent-videoradar-slot"
                className={isVideoRadarVisible ? 'block min-w-0 w-full' : 'hidden'}
                aria-hidden={!isVideoRadarVisible}
              >
                <SectionErrorBoundary sectionName="Explore" resetKey="discover:videoradar">
                  {videoRadarSlot}
                </SectionErrorBoundary>
              </div>

              {!isVideoRadarVisible && (
                <SectionErrorBoundary
                  sectionName={sectionMeta.label}
                  resetKey={`${activeSection}:${currentSubTabId}:${resetHeaderKey || ''}`}
                >
                  {children}
                </SectionErrorBoundary>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* MOBILE 4-DESTINATION BOTTOM BAR (< 768px) */}
      {!hideMobileBottomNav && (
        <nav
          aria-label="Mobile workspace navigation"
          data-testid="workspace-mobile-bottom-nav"
          className={`md:hidden fixed bottom-0 inset-x-0 ${LAYER_CLASS.APP_CHROME} bg-[#08090a]/92 backdrop-blur-md border-t border-white/[0.08]`}
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div className="grid grid-cols-4 items-center h-[64px] px-1.5 gap-1">
            {MOBILE_DESTINATIONS.map((item) => {
              const Icon = item.icon;
              const isActive = activeDestination === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`mobile-nav-${item.id}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    setMobileHubOpen(false);
                    setMobileHelperSheetOpen(false);
                    setMobileQuickCreateOpen(false);
                    if (item.id === 'explore') {
                      handleDiscoverTabPress(true);
                    } else {
                      handleSelectTopDestination(item.id);
                    }
                  }}
                  className={`flex flex-col items-center justify-center gap-1 min-h-[48px] min-w-[44px] h-[52px] rounded-xl border transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#191a1f] border-white/[0.12] text-[#f7f8f8]'
                      : 'border-transparent text-[#8a8f98]'
                  }`}
                >
                  {Icon ? (
                    <Icon
                      className={`w-5 h-5 shrink-0 ${isActive ? 'text-[#f7f8f8]' : 'text-[#8a8f98]'}`}
                      aria-hidden="true"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className={`flex h-[22px] w-[22px] items-center justify-center rounded-full text-[10px] font-semibold border shrink-0 ${
                        isActive
                          ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff]'
                          : 'bg-[#191a1f] text-[#d0d6e0] border-white/[0.18]'
                      }`}
                    >
                      {userInitial}
                    </span>
                  )}
                  <span
                    className={`text-[10.5px] tracking-tight leading-none whitespace-nowrap ${
                      isActive ? 'font-semibold text-[#f7f8f8]' : 'font-medium text-[#8a8f98]'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Existing Sheets (kept strictly functional and unmounted when closed) */}
      <MobileCommandHub
        open={mobileHubOpen}
        onClose={() => setMobileHubOpen(false)}
        activeSurfaceKey={activeSurfaceKey}
        advancedMode={advancedMode}
        onToggleAdvancedMode={onToggleAdvancedMode}
        onSelectTool={(item) => {
          setMobileHubOpen(false);
          if (item.actionType === 'open-settings') {
            onOpenSettings?.();
            return;
          }
          if (onSelectHubTool) {
            onSelectHubTool(item);
          } else {
            onSelectSubTab(item.section, item.subTab);
          }
        }}
        helperBrief={mobileHelperProps?.brief ?? null}
        onOpenDailyBrief={
          mobileHelperProps
            ? () => {
                setMobileHubOpen(false);
                setMobileHelperSheetOpen(true);
              }
            : undefined
        }
        onAskHelper={
          mobileHelperProps
            ? () => {
                setMobileHubOpen(false);
                mobileHelperProps.onAskHelper(mobileHelperProps.brief);
              }
            : undefined
        }
        onQuickNote={onOpenQuickNote}
        onQuickPhotoNote={onOpenImageNoteCapture}
        onQuickIgStories={onOpenQuickIgStories}
        onQuickGuidedScript={onOpenGuidedScript}
        onStartTour={onStartProductTour ? handleLaunchTour : undefined}
      />

      {mobileHelperProps && (
        <PersonalHelperMobileSheet
          {...mobileHelperProps}
          open={mobileHelperSheetOpen}
          onClose={() => setMobileHelperSheetOpen(false)}
        />
      )}

      <MobileQuickCreateSheet
        open={mobileQuickCreateOpen}
        onClose={() => setMobileQuickCreateOpen(false)}
        onOpenQuickNote={onOpenQuickNote}
        onOpenImageNoteCapture={onOpenImageNoteCapture}
        onOpenQuickIgStories={onOpenQuickIgStories}
        onOpenGuidedScript={onOpenGuidedScript}
        onOpenVideoEditor={onOpenVideoEditor}
        onCreateNewBoard={onCreateNewBoard}
      />

      <WorkspaceTooltipGuidePopover
        open={mobileGuideOpen}
        onClose={() => setMobileGuideOpen(false)}
        surfaceKey={activeSurfaceKey}
        tourCompleted={tourStatus === 'completed'}
        toolHintsEnabled={toolHintsEnabled}
        onToggleToolHints={handleToggleToolHints}
        onStartTour={onStartProductTour ? handleLaunchTour : undefined}
        mobileLayout
      />
    </div>
  );
};
