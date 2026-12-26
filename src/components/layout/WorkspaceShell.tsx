import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  Cloud,
  CloudOff,
  Compass,
  Dna,
  FileText,
  HelpCircle,
  Kanban,
  LayoutGrid,
  LogIn,
  LogOut,
  Plus,
  Radar,
  RefreshCw,
  Scissors,
  Search,
  Settings,
  Sparkles,
  StickyNote,
  User,
} from 'lucide-react';
import { LAYER_CLASS } from '../../utils/layerScale';
import { formatHandle } from '../../utils/handleUtils';
import { useLinkedAgentAssets, type MobileOpenSheetId } from '../../utils/ecosystemBus';
import { useScrollRevealHeader } from '../../hooks/useScrollRevealHeader';
import {
  getDesktopStandaloneSectionLabel,
  getDesktopSubTabsForView,
  getLocalizedSectionMeta,
  getMobileSubTabsForSection,
  isSecondaryMobileHubDestination,
  resolveCanonicalSurfaceKey,
  type WorkspaceSection,
  type WorkspaceSubTab,
  type WorkspaceSubTabMap,
  type WorkspaceToolRegistryItem,
} from './workspaceNavigation';
import { useLanguage, useRequireNamespace } from '../../i18n/LanguageContext';
import { FloatingNavDock } from './FloatingNavDock';
import { MobileCommandHub } from './MobileCommandHub';
import { MobileQuickCreateSheet } from './MobileQuickCreateSheet';
import {
  PersonalHelperMobileSheet,
  PersonalHelperPill,
  type PersonalHelperPillProps,
} from './PersonalHelperPill';
import { SectionErrorBoundary } from '../ErrorBoundary';
import {
  resolveActiveDockId,
  type FloatingDockItemId,
} from './floatingDockUtils';
import { isAdminUser } from '../../utils/adminAccess';

import { resolveDiscoverNavTapAction } from '../../utils/videoRadarScrollUtils';
import { WorkspaceUsageCard } from '../WorkspaceUsageCard';
import { HeaderCreditPill } from '../HeaderCreditPill';
import { LanguageSwitcher } from '../LanguageSwitcher';
import {
  ToolHintWrapper,
  WorkspaceTooltipGuidePopover,
} from './WorkspaceTooltipGuide';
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
  onOpenPlanUsage?: () => void;
  onSelectDockItem?: (id: FloatingDockItemId) => void;
  /** Called when clicking YouTuMax logo (desktop or mobile) to navigate to VideoRadar, scroll to top, and load fresh unseen videos */
  onBrandLogoClick?: () => void;
  /** Called when tapping active Discover while already near top to flush seen IDs and load fresh VideoRadar batch */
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
  /** When true on mobile (< 768px), suppresses the global 5-tab bottom dock so full-screen canvas tools (like Storyboard) avoid double bottom toolbars */
  hideMobileBottomNav?: boolean;
  fullViewportContent?: boolean;
  /** When true on desktop (md:+), removes outer padding so the AI Agent Board canvas spans 100% edge-to-edge */
  fullBleedDesktopCanvas?: boolean;
  /** Optional nested view key (e.g. Studio AI Agent Sources vs Canvas) that resets upper header visibility */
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
  /** Desktop-only (>= 768px) centered Named Personal AI Helper floating pill + Daily Brief popover */
  desktopHelperSlot?: React.ReactNode;
  /** Shared Personal AI Helper props powering the mobile top-bar chip, Command Hub card & full Daily Brief sheet */
  mobileHelperProps?: PersonalHelperPillProps | null;
  /** Incrementing nonce from canonical navigateWorkspace() to auto-dismiss open mobile sheets on navigation */
  mobileSheetDismissNonce?: number;
  /** Reports currently open mobile shell sheet to liveSurfaceContext for Brain V2 awareness */
  onActiveMobileSheetChange?: (sheet: MobileOpenSheetId) => void;
  banners?: React.ReactNode;
  /** Always-mounted VideoRadar feed slot kept alive via CSS visibility */
  videoRadarSlot: React.ReactNode;
  /** Active view content rendered whenever not showing VideoRadar */
  children: React.ReactNode;
}

const PRIMARY_STEPS: Array<{
  id: Exclude<
    WorkspaceSection,
    'dna' | 'content-studio' | 'dm-inbox' | 'video-analyzer' | 'video-editor'
  >;
  step: string;
  labelKey: string;
  mobileLabelKey: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'discover', step: '01', labelKey: 'nav.sections.discover', mobileLabelKey: 'nav.sections.discoverMobile', icon: Radar },
  { id: 'vault', step: '02', labelKey: 'nav.sections.vault', mobileLabelKey: 'nav.sections.vaultMobile', icon: Bookmark },
  { id: 'studio', step: '03', labelKey: 'nav.sections.studio', mobileLabelKey: 'nav.sections.studioMobile', icon: Sparkles },
  { id: 'pipeline', step: '04', labelKey: 'nav.sections.pipeline', mobileLabelKey: 'nav.sections.pipelineMobile', icon: Kanban },
];

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  activeSection,
  activeSubTabs,
  onSelectSection,
  onSelectSubTab,
  onOpenPlanUsage,
  onSelectDockItem,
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
  fullViewportContent = false,
  fullBleedDesktopCanvas = false,
  resetHeaderKey,
  creatorHandle,
  creatorDisplayName,
  userEmail,
  isGuestSession = false,
  scriptsCount = 0,
  guestRemainingMs = null,
  cloudSynced = false,
  pendingCloudSyncCount = 0,
  onRetryCloudSync,
  onSignIn,
  onSignOut,
  onExitGuest,
  onOpenSettings,
  onStartProductTour,
  dueReminderCount = 0,
  reminderSlot,
  desktopHelperSlot,
  mobileHelperProps,
  mobileSheetDismissNonce = 0,
  onActiveMobileSheetChange,
  banners,
  videoRadarSlot,
  children,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [quickCreateMenuOpen, setQuickCreateMenuOpen] = useState(false);
  const [guidePopoverOpen, setGuidePopoverOpen] = useState(false);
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
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileAccountMenuRef = useRef<HTMLDivElement | null>(null);
  const quickCreateMenuRef = useRef<HTMLDivElement | null>(null);
  const guideMenuRef = useRef<HTMLDivElement | null>(null);
  const lastHeaderHeightRef = useRef<number>(64);

  const handleToggleToolHints = (next: boolean) => {
    setToolHintsEnabled(next);
    writeToolHintsEnabled(next);
  };

  const handleLaunchTour = () => {
    setGuidePopoverOpen(false);
    setMobileGuideOpen(false);
    setMobileHubOpen(false);
    setAccountMenuOpen(false);
    setTourStatus('completed');
    onStartProductTour?.();
  };

  useEffect(() => {
    if (mobileSheetDismissNonce <= 0) return;
    setMobileHubOpen(false);
    setMobileHelperSheetOpen(false);
    setMobileQuickCreateOpen(false);
    setMobileGuideOpen(false);
    setGuidePopoverOpen(false);
    setAccountMenuOpen(false);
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
  const currentSubTabs = useMemo(
    () => getMobileSubTabsForSection(activeSection, resolvedIsAdmin, advancedMode, t),
    [activeSection, resolvedIsAdmin, advancedMode, t]
  );
  const desktopSubTabs = useMemo(
    () =>
      getDesktopSubTabsForView({
        activeSection,
        activeSubTabs,
        discoverTrackedMode,
        studioScriptsMode,
        pipelineMode,
        isAdmin: resolvedIsAdmin,
        advancedMode,
        t,
      }),
    [
      activeSection,
      activeSubTabs,
      discoverTrackedMode,
      studioScriptsMode,
      pipelineMode,
      resolvedIsAdmin,
      advancedMode,
      t,
    ]
  );
  const desktopStandaloneMeta = useMemo(
    () =>
      getDesktopStandaloneSectionLabel({
        activeSection,
        activeSubTabs,
        discoverTrackedMode,
        studioScriptsMode,
        pipelineMode,
        t,
      }),
    [activeSection, activeSubTabs, discoverTrackedMode, studioScriptsMode, pipelineMode, t]
  );
  const currentSubTabId = activeSubTabs[activeSection];
  const sectionMeta = useMemo(
    () => getLocalizedSectionMeta(activeSection, t),
    [activeSection, t]
  );
  const cleanHandle = formatHandle(creatorHandle) || null;

  const activeDockId = useMemo(
    () =>
      resolveActiveDockId({
        activeSection,
        activeSubTabs,
        discoverTrackedMode,
        studioScriptsMode,
        pipelineMode,
      }),
    [activeSection, activeSubTabs, discoverTrackedMode, studioScriptsMode, pipelineMode]
  );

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

  const isSecondaryHubActive = useMemo(
    () =>
      isSecondaryMobileHubDestination({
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
  const isCarouselsSection =
    activeSection === 'studio' && activeSubTabs.studio === 'carousels';
  const shiftForRightAgentDrawer = aiAgentOpen && !fullBleedDesktopCanvas;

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
    if (!isMobileBottomNav && onSelectDockItem) {
      onSelectDockItem('discover');
      return;
    }
    if (activeSection === 'discover' && currentSubTabId !== 'videoradar') {
      onSelectSubTab('discover', 'videoradar');
    } else {
      onSelectSection('discover');
    }
  };

  const handleDesktopDirectoryToolSelect = (item: WorkspaceToolRegistryItem) => {
    if (item.actionType === 'open-settings') {
      onOpenSettings?.();
      return;
    }
    if (onSelectHubTool) {
      onSelectHubTool(item);
      return;
    }
    onSelectSubTab(item.section, item.subTab);
  };

  const handleDockItemClick = (id: FloatingDockItemId) => {
    if (id === 'discover') {
      handleDiscoverTabPress(false);
      return;
    }
    if (onSelectDockItem) {
      onSelectDockItem(id);
      return;
    }
    if (id === 'notes') {
      onSelectSubTab('vault', 'quick-notes');
    } else if (id === 'pulse') {
      onSelectSubTab('discover', 'tracked');
    } else if (id === 'calendar') {
      onSelectSection('pipeline');
    } else if (id === 'brainstorm' || id === 'storyboard') {
      onSelectSubTab('studio', 'scripts');
    } else if (id === 'carousels') {
      onSelectSubTab('studio', 'carousels');
    } else {
      onSelectSection(id);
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

  // Close Account / Sync popover cleanly on Escape or outside click
  useEffect(() => {
    if (!accountMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      const targetNode = e.target as Node;
      const inDesktopMenu =
        accountMenuRef.current && accountMenuRef.current.contains(targetNode);
      const inMobileMenu =
        mobileAccountMenuRef.current && mobileAccountMenuRef.current.contains(targetNode);
      if (!inDesktopMenu && !inMobileMenu) {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [accountMenuOpen]);

  // Close desktop + Quick Create popover cleanly on Escape or outside click
  useEffect(() => {
    if (!quickCreateMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuickCreateMenuOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      const targetNode = e.target as Node;
      if (quickCreateMenuRef.current && !quickCreateMenuRef.current.contains(targetNode)) {
        setQuickCreateMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [quickCreateMenuOpen]);

  // Close desktop Page Guide popover cleanly on outside click
  useEffect(() => {
    if (!guidePopoverOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const targetNode = e.target as Node;
      if (guideMenuRef.current && !guideMenuRef.current.contains(targetNode)) {
        setGuidePopoverOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [guidePopoverOpen]);

  // Measure upper header height into a CSS variable so fullViewportContent sections sit cleanly
  // beneath the visible header and reclaim its full space when hidden — with zero React re-renders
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
  }, [activeSection, currentSubTabs.length, fullViewportContent]);

  // Reset scrollTop to 0 when navigating to non-VideoRadar sections/sub-tabs,
  // and preserve/restore VideoRadar's exact scrollTop across the display:none transition.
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
          // Temporarily suspend CSS scroll-snap so restored scrollTop is never pulled to another card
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

  const userInitial = (creatorDisplayName || userEmail || 'Y').trim().charAt(0).toUpperCase();

  const renderAccountPopoverContent = () => (
    <>
      {/* Identity Summary */}
      <div className="pb-2.5 mb-2.5 border-b border-white/[0.08]">
        <div className="text-xs font-semibold text-[#F8FAFC] truncate">
          {creatorDisplayName ||
            (isGuestSession ? t('nav.shell.guestSession') : t('nav.shell.creatorWorkspace'))}
        </div>
        <div className="text-[11px] font-mono text-[#71717A] truncate mt-0.5">
          {userEmail || cleanHandle || t('nav.shell.localWorkspace')}
        </div>
      </div>

      {/* Cloud Sync Status */}
      <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl bg-[#08090a]/80 border border-white/[0.08] mb-2">
        <div className="flex items-center gap-2 min-w-0">
          {cloudSynced ? (
            <Cloud className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
          ) : (
            <CloudOff className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" />
          )}
          <span className="text-[11px] text-[#d0d6e0] truncate">
            {pendingCloudSyncCount > 0
              ? t('nav.shell.pendingSync', { count: pendingCloudSyncCount })
              : cloudSynced
                ? t('nav.shell.cloudSynced')
                : isGuestSession
                  ? t('nav.shell.guestLocalMode')
                  : t('nav.shell.offlineLocal')}
          </span>
        </div>
        {onRetryCloudSync && cloudSynced && pendingCloudSyncCount > 0 && (
          <button
            type="button"
            onClick={() => {
              onRetryCloudSync();
              setAccountMenuOpen(false);
            }}
            aria-label={t('nav.shell.retryCloudSyncAria')}
            className="p-1 rounded-lg text-[#d0d6e0] hover:bg-white/[0.08] cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        )}
      </div>

      <WorkspaceUsageCard
        variant="compact"
        isGuestSession={isGuestSession}
        scriptsCount={scriptsCount}
        guestRemainingMs={guestRemainingMs}
        onUpgradeOrSignIn={
          onSignIn
            ? () => {
                onSignIn();
                setAccountMenuOpen(false);
              }
            : undefined
        }
      />

      {/* Global Language Selector inside Account Menu (zero header crowding at 1024px) */}
      <div className="mb-2">
        <LanguageSwitcher variant="menu-row" testId="workspace-account-language-switcher" />
      </div>

      {/* Popover Menu Actions */}
      <div className="space-y-1">
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onSelectSection('dna');
            setAccountMenuOpen(false);
          }}
          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs text-zinc-200 hover:bg-white/[0.06] hover:text-white cursor-pointer transition-colors"
        >
          <Dna className="w-3.5 h-3.5 text-[#d0d6e0]" />
          <span>{t('nav.shell.creatorDnaPlan')}</span>
        </button>

        {onOpenSettings && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onOpenSettings();
              setAccountMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] cursor-pointer transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-[#8a8f98]" />
            <span>{t('nav.shell.workspaceSettings')}</span>
          </button>
        )}

        {onStartProductTour && (
          <button
            type="button"
            role="menuitem"
            data-testid="account-menu-tour-btn"
            onClick={handleLaunchTour}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] cursor-pointer transition-colors"
          >
            <Compass className="w-3.5 h-3.5 text-[#d0d6e0]" />
            <span>{t('nav.shell.takeAppTour')}</span>
          </button>
        )}

        {isGuestSession || !userEmail ? (
          <>
            {onSignIn && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onSignIn();
                  setAccountMenuOpen(false);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold text-[#f7f8f8] hover:bg-[#191a1f] cursor-pointer transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{t('nav.shell.signInToSync')}</span>
              </button>
            )}
            {isGuestSession && onExitGuest && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onExitGuest();
                  setAccountMenuOpen(false);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t('nav.shell.exitGuestSession')}</span>
              </button>
            )}
          </>
        ) : (
          onSignOut && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onSignOut();
                setAccountMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs text-rose-300 hover:bg-rose-500/10 hover:text-rose-200 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t('nav.shell.signOut')}</span>
            </button>
          )
        )}
      </div>
    </>
  );

  const desktopHeaderBar = (
    <header className="hidden md:flex relative items-center justify-between gap-1.5 lg:gap-2 xl:gap-4 h-16 w-full max-w-full min-w-0 px-2.5 lg:px-3 xl:px-5 pointer-events-none">
      {/* Zone 1: Left Brand Pill (compact icon on 768px tablet, wordmark on lg+) */}
      <div className="shrink-0 z-20 pointer-events-auto">
        <button
          type="button"
          data-testid="desktop-brand-pill"
          onClick={triggerBrandLogoReset}
          aria-label={t('nav.shell.brandResetAria')}
          title={t('nav.shell.brandResetTitle')}
          className="youtumax-float-pill inline-flex items-center justify-center gap-2 h-10 w-10 lg:w-auto lg:px-3 xl:px-3.5 rounded-full bg-[#111215]/90 backdrop-blur-md border border-white/[0.09] hover:border-white/[0.16] cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70"
        >
          <div className="flex h-6 w-6 items-center justify-center rounded-full border border-white/[0.12] bg-[#191a1f] shrink-0">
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
          <span className="hidden lg:inline text-xs font-semibold tracking-tight text-[#f7f8f8] whitespace-nowrap">
            YouTuMax
          </span>
        </button>
      </div>

      {/* Zone 2: Center Sub-Tab Bar or Current Section Indicator (overflow-x-auto defense at 1024px) */}
      <div className="flex-1 min-w-0 flex items-center justify-center px-1 overflow-hidden pointer-events-none">
        <div className="pointer-events-auto min-w-0 max-w-full overflow-hidden">
          {desktopSubTabs.length > 0 ? (
            <div
              role="tablist"
              aria-label={t('nav.shell.sectionViewsAria', { section: sectionMeta.label })}
              data-testid="desktop-floating-subtabs"
              className="youtumax-float-pill flex items-center gap-0.5 xl:gap-1 min-w-0 max-w-full overflow-x-auto scrollbar-none rounded-full bg-[#111215]/90 backdrop-blur-md border border-white/[0.09] p-1"
            >
              {desktopSubTabs.map((tab) => {
                const isActive = currentSubTabId === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-testid={`subtab-${activeSection}-${tab.id}`}
                    onClick={() => onSelectSubTab(activeSection, tab.id)}
                    className={`min-h-[34px] px-2 lg:px-2.5 xl:px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all duration-150 ${
                      isActive
                        ? 'bg-[#191a1f] border border-white/[0.14] text-[#f7f8f8] font-semibold'
                        : 'border border-transparent text-[#8a8f98] hover:text-[#d0d6e0] hover:bg-white/[0.04]'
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
              className="youtumax-float-pill inline-flex items-center gap-2 h-10 px-3.5 xl:px-4 max-w-full rounded-full bg-[#111215]/90 backdrop-blur-md border border-white/[0.09]"
            >
              <span className="text-xs font-semibold tracking-tight text-[#f7f8f8] truncate">
                {desktopStandaloneMeta.label}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Zone 3: Right Clear Action Cluster (Search, Guide, + New, Today's Plan, Owner/Credits, Ask AI, Account) */}
      <div className="shrink-0 min-w-0 max-w-full z-20 pointer-events-auto">
        <div className="flex items-center gap-1 lg:gap-1.5 xl:gap-2 min-w-0 shrink-0">
          {onOpenQuickJump && (
            <ToolHintWrapper
              enabled={toolHintsEnabled}
              label={t('nav.shell.quickSearchLabel')}
              hint={t('nav.shell.quickSearchHint')}
            >
              <button
                type="button"
                data-testid="global-search-btn"
                onClick={onOpenQuickJump}
                aria-label={t('nav.shell.quickSearchAria')}
                className="youtumax-float-pill w-9 h-9 xl:w-10 xl:h-10 rounded-full bg-[#111215]/90 backdrop-blur-md border border-white/[0.09] hover:border-white/[0.16] text-[#8a8f98] hover:text-[#f7f8f8] flex items-center justify-center cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70"
              >
                <Search className="w-4 h-4" />
              </button>
            </ToolHintWrapper>
          )}

          {/* Contextual Page Guide & 6-Step Tour Trigger (auto-hidden once tour is completed; Replay Tour stays in Account Menu & Studio Settings) */}
          {tourStatus !== 'completed' && (
            <div ref={guideMenuRef} className="relative">
              <ToolHintWrapper
                enabled={toolHintsEnabled && !guidePopoverOpen}
                label={t('nav.shell.pageGuideHintLabel')}
                hint={t('nav.shell.pageGuideHintDesc')}
              >
                <button
                  type="button"
                  data-testid="desktop-guide-btn"
                  onClick={() => {
                    setQuickCreateMenuOpen(false);
                    setAccountMenuOpen(false);
                    setGuidePopoverOpen((open) => !open);
                  }}
                  aria-label={t('guide.pageGuideAria')}
                  aria-expanded={guidePopoverOpen}
                  aria-haspopup="dialog"
                  className={`youtumax-float-pill relative w-9 h-9 xl:w-10 xl:h-10 rounded-full bg-[#111215]/90 backdrop-blur-md border flex items-center justify-center cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 ${
                    guidePopoverOpen
                      ? 'border-white/[0.20] text-[#f7f8f8] bg-[#191a1f]'
                      : tourStatus === 'pending'
                        ? 'border-[#7c3aed]/50 text-[#e9d5ff] hover:border-[#7c3aed]/80'
                        : 'border-white/[0.09] text-[#8a8f98] hover:border-white/[0.16] hover:text-[#f7f8f8]'
                  }`}
                >
                  <HelpCircle className="w-4 h-4" />
                </button>
              </ToolHintWrapper>

              <WorkspaceTooltipGuidePopover
                open={guidePopoverOpen}
                onClose={() => setGuidePopoverOpen(false)}
                surfaceKey={activeSurfaceKey}
                tourCompleted={false}
                toolHintsEnabled={toolHintsEnabled}
                onToggleToolHints={handleToggleToolHints}
                onStartTour={onStartProductTour ? handleLaunchTour : undefined}
              />
            </div>
          )}

          {/* Unified + New Quick Create Menu */}
          <div ref={quickCreateMenuRef} className="relative">
            <ToolHintWrapper
              enabled={toolHintsEnabled && !quickCreateMenuOpen}
              label={t('nav.shell.quickCreateLabel')}
              hint={t('nav.shell.quickCreateHint')}
            >
              <button
                type="button"
                data-testid="desktop-quick-create-btn"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setGuidePopoverOpen(false);
                  setQuickCreateMenuOpen((open) => !open);
                }}
                aria-label={t('nav.shell.quickCreateAria')}
                aria-expanded={quickCreateMenuOpen}
                aria-haspopup="menu"
                className={`youtumax-float-pill inline-flex items-center justify-center gap-1.5 h-9 xl:h-10 w-9 xl:w-auto xl:px-3.5 rounded-full bg-[#111215]/90 backdrop-blur-md border text-xs font-semibold text-[#f7f8f8] cursor-pointer transition-colors duration-150 ease-out whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 ${
                  quickCreateMenuOpen
                    ? 'border-white/[0.20] bg-[#191a1f]'
                    : 'border-white/[0.09] hover:border-white/[0.18]'
                }`}
              >
                <Plus className="w-4 h-4 text-[#f7f8f8] shrink-0" />
                <span className="hidden xl:inline">{t('nav.shell.newBtn')}</span>
              </button>
            </ToolHintWrapper>

            {quickCreateMenuOpen && (
              <div
                role="menu"
                data-testid="desktop-quick-create-menu"
                className="absolute top-[calc(100%+10px)] right-0 z-[70] w-64 rounded-2xl bg-[#111215]/98 backdrop-blur-xl border border-white/[0.12] shadow-[0_18px_48px_rgba(0,0,0,0.72)] p-1.5 text-left space-y-1"
              >
                {onOpenGuidedScript && (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="quick-create-menu-guided-script"
                    onClick={() => {
                      setQuickCreateMenuOpen(false);
                      onOpenGuidedScript();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] cursor-pointer transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium text-[#f7f8f8]">{t('nav.shell.newGuidedScript')}</div>
                      <div className="text-[11px] text-[#8a8f98]">{t('nav.shell.newGuidedScriptDesc')}</div>
                    </div>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  data-testid="quick-create-menu-note"
                  onClick={() => {
                    setQuickCreateMenuOpen(false);
                    onOpenQuickNote();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] cursor-pointer transition-colors"
                >
                  <StickyNote className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-[#f7f8f8]">{t('nav.shell.quickNote')}</div>
                    <div className="text-[11px] text-[#8a8f98]">{t('nav.shell.quickNoteDesc')}</div>
                  </div>
                </button>

                {onOpenImageNoteCapture && (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="global-capture-note-btn"
                    onClick={() => {
                      setQuickCreateMenuOpen(false);
                      onOpenImageNoteCapture();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] cursor-pointer transition-colors"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium text-[#f7f8f8]">{t('nav.shell.photoImageNote')}</div>
                      <div className="text-[11px] text-[#8a8f98]">{t('nav.shell.photoImageNoteDesc')}</div>
                    </div>
                  </button>
                )}

                {onOpenQuickIgStories && (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="quick-create-menu-ig-stories"
                    onClick={() => {
                      setQuickCreateMenuOpen(false);
                      onOpenQuickIgStories();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] cursor-pointer transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium text-[#f7f8f8]">{t('nav.shell.quickIgStories')}</div>
                      <div className="text-[11px] text-[#8a8f98]">{t('nav.shell.quickIgStoriesDesc')}</div>
                    </div>
                  </button>
                )}

                {onOpenVideoEditor && (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="quick-create-menu-video-editor"
                    onClick={() => {
                      setQuickCreateMenuOpen(false);
                      onOpenVideoEditor();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] cursor-pointer transition-colors"
                  >
                    <Scissors className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium text-[#f7f8f8]">{t('nav.shell.editVideo')}</div>
                      <div className="text-[11px] text-[#8a8f98]">{t('nav.shell.editVideoDesc')}</div>
                    </div>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Docked Today's Plan / Daily Brief (replaces floating 2nd row!) */}
          {mobileHelperProps ? (
            <div data-testid="desktop-personal-helper-slot" className="shrink-0">
              <PersonalHelperPill {...mobileHelperProps} compact />
            </div>
          ) : desktopHelperSlot ? (
            <div data-testid="desktop-personal-helper-slot" className="shrink-0">
              {desktopHelperSlot}
            </div>
          ) : null}

          {/* Live 0ms Credit Wallet Pill */}
          <HeaderCreditPill
            onOpenPlanUsage={() => {
              if (onOpenPlanUsage) onOpenPlanUsage();
              else onSelectSubTab('dna', 'usage');
            }}
          />

          {/* Single Clear Ask AI Entry */}
          <ToolHintWrapper
            enabled={toolHintsEnabled}
            label={t('nav.shell.askAi')}
            hint={t('nav.shell.askAiHint')}
            align="right"
          >
            <button
              type="button"
              data-testid="global-ai-agent-btn"
              onClick={onToggleAiAgent}
              aria-label={aiAgentOpen ? t('nav.shell.closeAskAiAria') : t('nav.shell.openAskAiAria')}
              aria-pressed={aiAgentOpen}
              className={`youtumax-float-pill relative inline-flex items-center gap-1.5 h-9 xl:h-10 px-2.5 xl:px-3.5 rounded-full backdrop-blur-md border text-xs font-semibold cursor-pointer transition-colors duration-150 ease-out whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 ${
                aiAgentOpen
                  ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a]'
                  : 'bg-[#191a1f] border-white/[0.12] text-[#f7f8f8] hover:border-white/[0.22]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="xl:hidden">{t('nav.shell.askAiShort')}</span>
              <span className="hidden xl:inline">{t('nav.shell.askAi')}</span>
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
          </ToolHintWrapper>

          {/* Quick Authenticated Language Switcher (lg+ desktop header; Account Menu popover handles tablet/mobile) */}
          <div className="hidden lg:inline-flex shrink-0">
            <LanguageSwitcher
              variant="compact"
              align="right"
              testId="workspace-header-language-switcher"
            />
          </div>

          {/* Account & Sync Avatar */}
          <div ref={accountMenuRef} className="relative">
            <button
              type="button"
              data-testid="global-account-menu-btn"
              onClick={() => {
                setQuickCreateMenuOpen(false);
                setGuidePopoverOpen(false);
                setAccountMenuOpen((open) => !open);
              }}
              aria-label={t('nav.shell.accountSyncAria')}
              aria-expanded={accountMenuOpen}
              aria-haspopup="menu"
              title={t('nav.shell.accountSyncTitle')}
              className={`youtumax-float-pill relative w-9 h-9 xl:w-10 xl:h-10 rounded-full bg-[#111215]/90 backdrop-blur-md border flex items-center justify-center cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 ${
                accountMenuOpen
                  ? 'border-white/[0.22] text-[#f7f8f8] bg-[#191a1f]'
                  : 'border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.16] hover:text-[#f7f8f8]'
              }`}
            >
              {userEmail || creatorDisplayName ? (
                <span className="text-xs font-semibold tracking-tight">
                  {userInitial}
                </span>
              ) : (
                <User className="w-4 h-4" />
              )}
              <span
                aria-hidden="true"
                className={`absolute bottom-1 right-1 w-2 h-2 rounded-full ring-2 ring-[#111215] ${
                  pendingCloudSyncCount > 0
                    ? 'bg-[#7c3aed]'
                    : cloudSynced
                      ? 'bg-[#22c55e]'
                      : 'bg-[#8a8f98]'
                }`}
              />
            </button>

            {accountMenuOpen && (
              <div
                role="menu"
                data-testid="global-account-popover"
                className="absolute top-[calc(100%+10px)] right-0 z-[70] w-64 rounded-2xl bg-[#111215]/98 backdrop-blur-xl border border-white/[0.12] shadow-[0_18px_48px_rgba(0,0,0,0.72)] p-3 text-left"
              >
                {renderAccountPopoverContent()}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );

  return (
    <div
      id="studio-tour-camera-stage"
      style={{ ['--bottom-nav-height' as string]: '64px' }}
      className="h-[100dvh] overflow-hidden relative flex w-full max-w-full bg-[#08090a] text-[#f7f8f8]"
    >
      {/* =========================================================
          DESKTOP LABELED LEFT NAVIGATION RAIL (>= 768px)
          ========================================================= */}
      <FloatingNavDock
        activeDockId={activeDockId}
        activeSurfaceKey={activeSurfaceKey}
        onSelectDockItem={handleDockItemClick}
        onSelectTool={handleDesktopDirectoryToolSelect}
        dueReminderCount={dueReminderCount}
        advancedMode={advancedMode}
        onToggleAdvancedMode={onToggleAdvancedMode}
        collapsed={railCollapsed}
        onToggleCollapsed={() => setRailCollapsed((prev) => !prev)}
      />

      {/* =========================================================
          MAIN CONTENT COLUMN & SINGLE UNIFIED SCROLL CONTAINER
          ========================================================= */}
      <div className="flex-1 min-w-0 h-[100dvh] relative flex flex-col overflow-hidden">
        {!fullBleedDesktopCanvas && (
          <div
            data-testid="desktop-docked-header"
            className={`hidden md:block shrink-0 relative ${LAYER_CLASS.APP_CHROME} pointer-events-none`}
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
          {/* Stop 0 Top Anchor (Mobile Discover -> VideoRadar only: keeps scrollTop = 0 resting stop cleanly reachable) */}
          {isVideoRadarVisible && !fullViewportContent && (
            <div
              aria-hidden="true"
              data-testid="videoradar-top-snap-anchor"
              className="h-px -mb-px w-full shrink-0 pointer-events-none max-md:snap-start md:snap-none"
            />
          )}

          {/* MOBILE UPPER HEADER & SUB-TAB BAR (scroll-down hide, scroll-up reveal everywhere including VideoRadar) */}
          <div
            ref={headerRef}
            data-testid="workspace-scroll-reveal-header"
            data-header-hidden="false"
            className={`${
              fullViewportContent ? 'absolute top-0 inset-x-0' : 'sticky top-0'
            } ${!fullBleedDesktopCanvas ? 'md:hidden ' : ''}${LAYER_CLASS.APP_CHROME} shrink-0 bg-[#08090a]/90 backdrop-blur-md border-b border-white/[0.08] md:bg-transparent md:backdrop-blur-none md:border-b-0 md:pointer-events-none transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none will-change-transform translate-y-0 opacity-100 pointer-events-auto data-[header-hidden=true]:-translate-y-full data-[header-hidden=true]:opacity-0 data-[header-hidden=true]:pointer-events-none`}
          >
            {fullBleedDesktopCanvas ? desktopHeaderBar : null}


            {/* MOBILE 2-ROW TOP BAR (< 768px) */}
            <header className="md:hidden pt-[env(safe-area-inset-top,0px)]">
              {/* Row 1: Clickable Brand Logo + Section Title | Plan, +, AI, ? Guide, Account */}
              <div className="min-h-[54px] px-2 min-[390px]:px-2.5 flex items-center justify-between gap-1 min-w-0">
                <button
                  type="button"
                  data-testid="mobile-brand-pill"
                  onClick={triggerBrandLogoReset}
                  aria-label={t('nav.shell.brandResetAria')}
                  title={t('nav.shell.brandResetMobileTitle')}
                  className="flex items-center gap-1.5 min-[390px]:gap-2 min-w-0 min-h-[44px] pr-0.5 rounded-lg text-left hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70"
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
                  <span className="text-[13px] min-[390px]:text-[13.5px] font-semibold tracking-tight text-[#f7f8f8] whitespace-nowrap truncate">
                    {sectionMeta.label}
                  </span>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  {mobileHelperProps ? (
                    <button
                      type="button"
                      data-testid="mobile-personal-helper-chip"
                      aria-label={t('nav.shell.mobileDailyBriefAria', {
                        name: mobileHelperProps.brief.helperName,
                      })}
                      aria-expanded={mobileHelperSheetOpen}
                      aria-haspopup="dialog"
                      onClick={() => {
                        setMobileHubOpen(false);
                        setMobileQuickCreateOpen(false);
                        setMobileGuideOpen(false);
                        setAccountMenuOpen(false);
                        setMobileHelperSheetOpen(true);
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-1.5 min-[430px]:px-2.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        mobileHelperSheetOpen
                          ? 'bg-[#191a1f] border-white/[0.20] text-[#f7f8f8]'
                          : 'bg-[#111215] border-white/[0.09] text-[#f7f8f8]'
                      }`}
                    >
                      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                        {mobileHelperProps.brief.hasUrgentPulse && (
                          <span className="absolute inline-flex h-full w-full rounded-full bg-[#22c55e]/60 animate-ping motion-reduce:hidden" />
                        )}
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-[#22c55e]" />
                      </span>
                      <span className="hidden min-[430px]:inline max-w-[78px] truncate">
                        {mobileHelperProps.brief.helperName === 'AI Helper' ? (
                          <>
                            <span className="min-[460px]:hidden">{t('nav.shell.dailyPlanShort')}</span>
                            <span className="hidden min-[460px]:inline">{t('nav.shell.dailyPlanFull')}</span>
                          </>
                        ) : (
                          mobileHelperProps.brief.helperName
                        )}
                      </span>
                      {(() => {
                        const mobileCount = mobileHelperProps.directorGuidance
                          ? mobileHelperProps.directorGuidance.activeBadgeCount
                          : mobileHelperProps.brief.badgeCount;
                        if (mobileCount <= 0) return null;
                        const tone = mobileHelperProps.directorGuidance?.primaryMove?.tone;
                        const toneCls =
                          tone === 'urgent'
                            ? 'bg-rose-500/15 border-rose-400/35 text-rose-300'
                            : tone === 'momentum'
                              ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                              : 'bg-sky-500/15 border-sky-400/35 text-sky-300';
                        return (
                          <span
                            data-testid="mobile-director-guidance-badge"
                            className={`inline-flex items-center justify-center min-w-[17px] h-[17px] px-1 rounded-full border font-mono text-[10px] font-semibold tabular-nums ${toneCls}`}
                          >
                            {mobileCount}
                          </span>
                        );
                      })()}
                    </button>
                  ) : onOpenQuickJump ? (
                    <button
                      type="button"
                      data-testid="mobile-search-btn"
                      onClick={onOpenQuickJump}
                      aria-label={t('nav.shell.searchWorkspaceAria')}
                      className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl border border-white/[0.09] bg-[#111215] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                    >
                      <Search className="w-4 h-4 shrink-0" />
                    </button>
                  ) : null}

                  <button
                    type="button"
                    data-testid="mobile-quick-create-btn"
                    onClick={() => {
                      setMobileHubOpen(false);
                      setMobileHelperSheetOpen(false);
                      setMobileGuideOpen(false);
                      setAccountMenuOpen(false);
                      setMobileQuickCreateOpen(true);
                    }}
                    aria-label={t('nav.shell.quickCreateLabel')}
                    aria-expanded={mobileQuickCreateOpen}
                    aria-haspopup="dialog"
                    className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl border transition-colors cursor-pointer ${
                      mobileQuickCreateOpen
                        ? 'bg-[#191a1f] border-white/[0.20] text-[#f7f8f8]'
                        : 'border-white/[0.09] bg-[#111215] text-[#f7f8f8]'
                    }`}
                  >
                    <Plus className="w-4 h-4 text-[#f7f8f8] shrink-0" />
                  </button>

                  {!hideAiAgentTrigger && (
                    <button
                      type="button"
                      data-testid="mobile-ai-agent-btn"
                      onClick={onToggleAiAgent}
                      aria-label={t('nav.shell.openAiAgentAria')}
                      aria-pressed={aiAgentOpen}
                      className={`inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] px-1.5 min-[430px]:px-2.5 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer ${
                        aiAgentOpen
                          ? 'bg-[#ffffff] text-[#08090a]'
                          : 'border border-white/[0.12] bg-[#191a1f] text-[#f7f8f8]'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden min-[430px]:inline">{t('nav.shell.askAiShort')}</span>
                      {linkedAssetsCount > 0 && (
                        <span className="font-mono text-[10px] tabular-nums">
                          {linkedAssetsCount}
                        </span>
                      )}
                    </button>
                  )}

                  <HeaderCreditPill
                    compact
                    onOpenPlanUsage={() => {
                      setMobileHubOpen(false);
                      setMobileHelperSheetOpen(false);
                      setMobileQuickCreateOpen(false);
                      setMobileGuideOpen(false);
                      setAccountMenuOpen(false);
                      if (onOpenPlanUsage) onOpenPlanUsage();
                      else onSelectSubTab('dna', 'usage');
                    }}
                  />

                  {tourStatus !== 'completed' && (
                    <button
                      type="button"
                      data-testid="mobile-guide-btn"
                      onClick={() => {
                        setMobileHubOpen(false);
                        setMobileHelperSheetOpen(false);
                        setMobileQuickCreateOpen(false);
                        setAccountMenuOpen(false);
                        setMobileGuideOpen(true);
                      }}
                      aria-label={t('guide.pageGuideAria')}
                      aria-expanded={mobileGuideOpen}
                      aria-haspopup="dialog"
                      className={`hidden min-[430px]:inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl border bg-[#111215] transition-colors cursor-pointer ${
                        mobileGuideOpen
                          ? 'border-white/[0.20] text-[#f7f8f8] bg-[#191a1f]'
                          : tourStatus === 'pending'
                            ? 'border-[#7c3aed]/50 text-[#e9d5ff]'
                            : 'border-white/[0.09] text-[#8a8f98]'
                      }`}
                    >
                      <HelpCircle className="w-4 h-4 shrink-0" />
                    </button>
                  )}

                  <div ref={mobileAccountMenuRef} className="relative">
                    <button
                      type="button"
                      data-testid="mobile-account-menu-btn"
                      onClick={() => {
                        setMobileGuideOpen(false);
                        setAccountMenuOpen((open) => !open);
                      }}
                      aria-label={t('nav.shell.accountSyncAria')}
                      aria-expanded={accountMenuOpen}
                      aria-haspopup="menu"
                      className={`relative inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl border bg-[#111215] cursor-pointer ${
                        accountMenuOpen
                          ? 'border-white/[0.22] text-[#f7f8f8] bg-[#191a1f]'
                          : 'border-white/[0.09] text-[#d0d6e0]'
                      }`}
                    >
                      {userEmail || creatorDisplayName ? (
                        <span className="text-xs font-semibold tracking-tight">{userInitial}</span>
                      ) : (
                        <User className="w-4 h-4" />
                      )}
                      <span
                        aria-hidden="true"
                        className={`absolute bottom-1.5 right-1.5 w-2 h-2 rounded-full ring-2 ring-[#111215] ${
                          pendingCloudSyncCount > 0
                            ? 'bg-[#7c3aed]'
                            : cloudSynced
                              ? 'bg-[#22c55e]'
                              : 'bg-[#8a8f98]'
                        }`}
                      />
                    </button>

                    {accountMenuOpen && (
                      <div
                        role="menu"
                        data-testid="mobile-account-popover"
                        className="absolute top-[calc(100%+8px)] right-0 z-50 w-64 rounded-2xl bg-[#111215]/98 md:backdrop-blur-xl border border-white/[0.12] shadow-[0_18px_48px_rgba(0,0,0,0.65)] p-3 text-left"
                      >
                        {renderAccountPopoverContent()}
                        <div className="min-[430px]:hidden mt-2 pt-2 border-t border-white/[0.08]">
                          <button
                            type="button"
                            onClick={() => {
                              setAccountMenuOpen(false);
                              setMobileGuideOpen(true);
                            }}
                            className="w-full min-h-[44px] px-2.5 rounded-xl flex items-center gap-2 text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] hover:bg-[#191a1f] cursor-pointer"
                          >
                            <HelpCircle className="w-4 h-4 text-[#d0d6e0] shrink-0" />
                            <span>{t('guide.pageGuideTitle')}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 2: Horizontally Scrollable Sub-Tab Pill Strip (>= 44px thumb height) */}
              {currentSubTabs.length > 0 && (
                <div
                  role="tablist"
                  aria-label={t('nav.shell.sectionSubnavAria', { section: sectionMeta.label })}
                  className="flex items-center gap-1 overflow-x-auto scrollbar-none pl-2.5 pr-3 pb-2 pt-0.5 max-w-full"
                >
                  {currentSubTabs.map((tab) => {
                    const isActive = currentSubTabId === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        data-testid={`mobile-subtab-${activeSection}-${tab.id}`}
                        ref={(el) => {
                          if (isActive && el && typeof el.scrollIntoView === 'function') {
                            el.scrollIntoView({ inline: 'nearest', block: 'nearest' });
                          }
                        }}
                        onClick={() => onSelectSubTab(activeSection, tab.id)}
                        className={`min-h-[44px] px-2 sm:px-2.5 py-1.5 rounded-full text-[11px] sm:text-xs font-medium whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#191a1f] border-white/[0.16] text-[#f7f8f8] font-semibold'
                            : 'bg-[#111215] border-white/[0.08] text-[#8a8f98]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </header>

            {/* Mobile-only (< 768px) legacy Idea Reminder pill — strictly preserved untouched */}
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
                      shiftForRightAgentDrawer
                        ? railCollapsed
                          ? 'pl-0 md:pl-[76px] md:pr-[424px]'
                          : 'pl-0 md:pl-[76px] lg:pl-[188px] md:pr-[424px]'
                        : railCollapsed
                          ? 'pl-0 md:pl-[76px] md:pr-6'
                          : 'pl-0 md:pl-[76px] lg:pl-[188px] md:pr-6'
                    }`
                  : `min-w-0 flex flex-col transition-[padding] duration-200 ease-out motion-reduce:transition-none ${
                      shiftForRightAgentDrawer
                        ? railCollapsed
                          ? 'pl-0 md:pl-[76px] md:pr-[424px]'
                          : 'pl-0 md:pl-[76px] lg:pl-[188px] md:pr-[424px]'
                        : railCollapsed
                          ? 'pl-0 md:pl-[76px] md:pr-6'
                          : 'pl-0 md:pl-[76px] lg:pl-[188px] md:pr-6'
                    }`
            }
          >
            {banners ? (
              <div className={fullBleedDesktopCanvas ? 'md:pt-16 shrink-0' : 'shrink-0'}>
                {banners}
              </div>
            ) : null}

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
              {/* Persistent VideoRadar Mount (never unmounts on tab switch — zero lost scroll / zero extra API calls) */}
              <div
                data-testid="persistent-videoradar-slot"
                className={isVideoRadarVisible ? 'block min-w-0 w-full' : 'hidden'}
                aria-hidden={!isVideoRadarVisible}
              >
                <SectionErrorBoundary sectionName="VideoRadar" resetKey="discover:videoradar">
                  {videoRadarSlot}
                </SectionErrorBoundary>
              </div>

              {/* Active Non-VideoRadar Content */}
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

      {/* =========================================================
          MOBILE OS 5-SLOT THUMB DOCK (< 768px)
          Discover · Vault · Studio · Pipeline · Hub (⊞)
          Hidden on full-screen canvas modes (e.g. Storyboard) so only one bottom toolbar appears
          ========================================================= */}
      {!hideMobileBottomNav && (
      <nav
        aria-label={t('nav.shell.mobileNavAria')}
        data-testid="workspace-mobile-bottom-nav"
        className={`md:hidden fixed bottom-0 inset-x-0 ${LAYER_CLASS.APP_CHROME} bg-[#08090a]/92 backdrop-blur-md border-t border-white/[0.08]`}
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="grid grid-cols-5 items-center min-h-[56px] px-1 gap-0.5">
          {PRIMARY_STEPS.map((item) => {
            const Icon = item.icon;
            const isActive =
              !mobileHubOpen && !isSecondaryHubActive && activeSection === item.id;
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
                  if (item.id === 'discover') {
                    handleDiscoverTabPress(true);
                  } else {
                    onSelectSection(item.id);
                  }
                }}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[48px] min-w-[44px] rounded-xl border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#191a1f] border-white/[0.12] text-[#f7f8f8]'
                    : 'border-transparent text-[#8a8f98]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
                  {t(item.mobileLabelKey)}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            data-testid="mobile-nav-hub"
            aria-label={t('nav.shell.openAllToolsAria')}
            aria-current={isSecondaryHubActive ? 'page' : undefined}
            aria-expanded={mobileHubOpen}
            aria-haspopup="dialog"
            onClick={() => {
              setMobileHelperSheetOpen(false);
              setMobileQuickCreateOpen(false);
              setAccountMenuOpen(false);
              setMobileHubOpen((open) => !open);
            }}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] min-w-[44px] rounded-xl border transition-colors cursor-pointer ${
              mobileHubOpen || isSecondaryHubActive
                ? 'bg-[#191a1f] border-white/[0.12] text-[#f7f8f8]'
                : 'border-transparent text-[#8a8f98]'
            }`}
          >
            <LayoutGrid className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
              {t('nav.shell.allTools')}
            </span>
            {isSecondaryHubActive && !mobileHubOpen && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1/2 translate-x-3 w-1.5 h-1.5 rounded-full bg-[#7c3aed]"
              />
            )}
          </button>
        </div>
      </nav>
      )}

      {/* Mobile OS Slide-Up Command Hub (strictly unmounted when closed) */}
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
        onStartTour={onStartProductTour && tourStatus !== 'completed' ? handleLaunchTour : undefined}
      />

      {/* Mobile OS Full Daily Brief Sheet (strictly unmounted when closed) */}
      {mobileHelperProps && (
        <PersonalHelperMobileSheet
          {...mobileHelperProps}
          open={mobileHelperSheetOpen}
          onClose={() => setMobileHelperSheetOpen(false)}
        />
      )}

      {/* Mobile OS + Quick-Create Sheet (strictly unmounted when closed) */}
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

      {/* Mobile Page Guide & Guided Tour Sheet */}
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
