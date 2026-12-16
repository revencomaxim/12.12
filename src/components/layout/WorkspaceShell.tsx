import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  Cloud,
  CloudOff,
  Dna,
  FileText,
  Kanban,
  LogIn,
  LogOut,
  Plus,
  Radar,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  User,
} from 'lucide-react';
import { LAYER_CLASS } from '../../utils/layerScale';
import { formatHandle } from '../../utils/handleUtils';
import { useLinkedAgentAssets } from '../../utils/ecosystemBus';
import { useScrollRevealHeader } from '../../hooks/useScrollRevealHeader';
import {
  getDesktopStandaloneSectionLabel,
  getDesktopSubTabsForView,
  getMobileSubTabsForSection,
  SECTION_TITLES,
  type WorkspaceSection,
  type WorkspaceSubTab,
  type WorkspaceSubTabMap,
} from './workspaceNavigation';
import { FloatingNavDock } from './FloatingNavDock';
import { SectionErrorBoundary } from '../ErrorBoundary';
import {
  resolveActiveDockId,
  type FloatingDockItemId,
} from './floatingDockUtils';
import { isAdminUser } from '../../utils/adminAccess';

import { resolveDiscoverNavTapAction } from '../../utils/videoRadarScrollUtils';

export interface WorkspaceShellProps {
  activeSection: WorkspaceSection;
  activeSubTabs: WorkspaceSubTabMap;
  onSelectSection: (section: WorkspaceSection) => void;
  onSelectSubTab: (section: WorkspaceSection, subTab: WorkspaceSubTab) => void;
  onSelectDockItem?: (id: FloatingDockItemId) => void;
  /** Called when clicking YouTuMax logo (desktop or mobile) to navigate to VideoRadar, scroll to top, and load fresh unseen videos */
  onBrandLogoClick?: () => void;
  /** Called when tapping active Discover while already near top to flush seen IDs and load fresh VideoRadar batch */
  onRequestFreshRadarReset?: () => void;
  discoverTrackedMode?: 'creators' | 'my-channel';
  studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
  pipelineMode?: 'shoot-board' | 'timeline';
  isAdmin?: boolean;
  onOpenQuickNote: () => void;
  onOpenQuickIgStories?: () => void;
  onOpenImageNoteCapture?: () => void;
  onToggleAiAgent: () => void;
  onOpenQuickJump?: () => void;
  aiAgentOpen: boolean;
  hideAiAgentTrigger?: boolean;
  fullViewportContent?: boolean;
  /** When true on desktop (md:+), removes outer padding so the AI Agent Board canvas spans 100% edge-to-edge */
  fullBleedDesktopCanvas?: boolean;
  /** Optional nested view key (e.g. Studio AI Agent Sources vs Canvas) that resets upper header visibility */
  resetHeaderKey?: string;
  creatorHandle?: string | null;
  creatorDisplayName?: string | null;
  userEmail?: string | null;
  isGuestSession?: boolean;
  cloudSynced?: boolean;
  pendingCloudSyncCount?: number;
  onRetryCloudSync?: () => void;
  onSignIn?: () => void;
  onSignOut?: () => void;
  onExitGuest?: () => void;
  onOpenSettings?: () => void;
  dueReminderCount?: number;
  reminderSlot?: React.ReactNode;
  /** Desktop-only (>= 768px) centered Named Personal AI Helper floating pill + Daily Brief popover */
  desktopHelperSlot?: React.ReactNode;
  banners?: React.ReactNode;
  /** Always-mounted VideoRadar feed slot kept alive via CSS visibility */
  videoRadarSlot: React.ReactNode;
  /** Active view content rendered whenever not showing VideoRadar */
  children: React.ReactNode;
}

const PRIMARY_STEPS: Array<{
  id: Exclude<WorkspaceSection, 'dna' | 'content-studio' | 'dm-inbox' | 'video-analyzer'>;
  step: string;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'discover', step: '01', label: 'Discover', mobileLabel: 'Discover', icon: Radar },
  { id: 'vault', step: '02', label: 'Vault', mobileLabel: 'Vault', icon: Bookmark },
  { id: 'studio', step: '03', label: 'Studio', mobileLabel: 'Studio', icon: Sparkles },
  { id: 'pipeline', step: '04', label: 'Pipeline', mobileLabel: 'Pipeline', icon: Kanban },
];

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  activeSection,
  activeSubTabs,
  onSelectSection,
  onSelectSubTab,
  onSelectDockItem,
  onBrandLogoClick,
  onRequestFreshRadarReset,
  discoverTrackedMode = 'creators',
  studioScriptsMode = 'scripts',
  pipelineMode = 'shoot-board',
  isAdmin: isAdminProp,
  onOpenQuickNote,
  onOpenQuickIgStories,
  onOpenImageNoteCapture,
  onToggleAiAgent,
  onOpenQuickJump,
  aiAgentOpen,
  hideAiAgentTrigger = false,
  fullViewportContent = false,
  fullBleedDesktopCanvas = false,
  resetHeaderKey,
  creatorHandle,
  creatorDisplayName,
  userEmail,
  isGuestSession = false,
  cloudSynced = false,
  pendingCloudSyncCount = 0,
  onRetryCloudSync,
  onSignIn,
  onSignOut,
  onExitGuest,
  onOpenSettings,
  dueReminderCount = 0,
  reminderSlot,
  desktopHelperSlot,
  banners,
  videoRadarSlot,
  children,
}) => {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [quickCreateMenuOpen, setQuickCreateMenuOpen] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const contentWrapperRef = useRef<HTMLDivElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileAccountMenuRef = useRef<HTMLDivElement | null>(null);
  const quickCreateMenuRef = useRef<HTMLDivElement | null>(null);
  const lastHeaderHeightRef = useRef<number>(64);

  const linkedAssetsCount = useLinkedAgentAssets().length;
  const resolvedIsAdmin = isAdminProp ?? isAdminUser(userEmail);
  const currentSubTabs = useMemo(
    () => getMobileSubTabsForSection(activeSection, resolvedIsAdmin),
    [activeSection, resolvedIsAdmin]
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
      }),
    [activeSection, activeSubTabs, discoverTrackedMode, studioScriptsMode, pipelineMode, resolvedIsAdmin]
  );
  const desktopStandaloneMeta = useMemo(
    () =>
      getDesktopStandaloneSectionLabel({
        activeSection,
        activeSubTabs,
        discoverTrackedMode,
        studioScriptsMode,
        pipelineMode,
      }),
    [activeSection, activeSubTabs, discoverTrackedMode, studioScriptsMode, pipelineMode]
  );
  const currentSubTabId = activeSubTabs[activeSection];
  const sectionMeta = SECTION_TITLES[activeSection];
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
    disabled: isVideoRadarVisible && !fullViewportContent,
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

  // Always land at top (scrollTop = 0) when opening VideoRadar or switching sections/sub-tabs
  const prevWasVideoRadarRef = useRef<boolean>(isVideoRadarVisible);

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
      el.scrollTop = 0;
      requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0;
        }
      });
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
          {creatorDisplayName || (isGuestSession ? 'Guest Session' : 'Creator Workspace')}
        </div>
        <div className="text-[11px] font-mono text-[#71717A] truncate mt-0.5">
          {userEmail || cleanHandle || 'Local workspace'}
        </div>
      </div>

      {/* Cloud Sync Status */}
      <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl bg-[#0B0D10]/70 border border-white/[0.06] mb-2">
        <div className="flex items-center gap-2 min-w-0">
          {cloudSynced ? (
            <Cloud className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <CloudOff className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          )}
          <span className="text-[11px] text-zinc-300 truncate">
            {pendingCloudSyncCount > 0
              ? `${pendingCloudSyncCount} pending sync`
              : cloudSynced
                ? 'Cloud Synced'
                : isGuestSession
                  ? 'Guest Local Mode'
                  : 'Offline / Local'}
          </span>
        </div>
        {onRetryCloudSync && cloudSynced && pendingCloudSyncCount > 0 && (
          <button
            type="button"
            onClick={() => {
              onRetryCloudSync();
              setAccountMenuOpen(false);
            }}
            aria-label="Retry cloud sync"
            className="p-1 rounded-lg text-amber-400 hover:bg-white/[0.08] cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        )}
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
          <Dna className="w-3.5 h-3.5 text-[#F59E0B]" />
          <span>Creator DNA &amp; Plan</span>
        </button>

        {onOpenSettings && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onOpenSettings();
              setAccountMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs text-zinc-200 hover:bg-white/[0.06] hover:text-white cursor-pointer transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-zinc-400" />
            <span>Workspace Settings</span>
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
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium text-[#F59E0B] hover:bg-amber-500/10 cursor-pointer transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In to Sync</span>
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
                <span>Exit Guest Session</span>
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
              <span>Sign Out</span>
            </button>
          )
        )}
      </div>
    </>
  );

  const desktopHeaderBar = (
    <header className="hidden md:flex relative items-center h-16 w-full">
      {/* Layer 1: Left Floating Glass Brand Pill */}
      <div className="absolute left-4 top-3 z-20 pointer-events-auto">
        <button
          type="button"
          data-testid="desktop-brand-pill"
          onClick={triggerBrandLogoReset}
          title="Jump to top & load fresh VideoRadar"
          style={{ animationDelay: '0s' }}
          className="youtumax-float-pill inline-flex items-center gap-2.5 h-10 px-3.5 rounded-full bg-[#111419]/65 backdrop-blur-xl border border-white/[0.10] hover:border-white/[0.22] shadow-[0_8px_24px_rgba(0,0,0,0.4)] cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/70"
        >
          <div className="flex h-6 w-6 items-center justify-center rounded-full border border-white/[0.12] bg-[#0B0D10]/90 shrink-0">
            <svg
              className="h-3.5 w-3.5 text-amber-500"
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
              <circle cx="12" cy="12" r="2.2" fill="#F59E0B" stroke="none" />
            </svg>
          </div>
          <span className="text-xs font-semibold tracking-tight text-[#F8FAFC] whitespace-nowrap">
            YouTuMax
          </span>
        </button>
      </div>

      {/* Layer 2: Center Sub-Tab Frame — symmetrically centered on xl (>=1280px) viewport */}
      <div className="w-full md:pl-36 md:pr-64 lg:px-64 flex items-center justify-center pointer-events-none">
        <div className="pointer-events-auto min-w-0 max-w-full">
          {desktopSubTabs.length > 0 ? (
            <div
              role="tablist"
              aria-label={`${sectionMeta.label} views`}
              data-testid="desktop-floating-subtabs"
              style={{ animationDelay: '0.7s' }}
              className="youtumax-float-pill inline-flex items-center gap-1 max-w-full overflow-x-auto scrollbar-none rounded-full bg-[#111419]/65 backdrop-blur-xl border border-white/[0.10] p-1 shadow-[0_8px_28px_rgba(0,0,0,0.45)]"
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
                    className={`px-2.5 lg:px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all duration-150 ${
                      isActive
                        ? 'bg-[#F59E0B] text-[#0B0D10] font-semibold shadow-sm'
                        : 'text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.06]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          ) : isCarouselsSection ? (
            desktopHelperSlot ? (
              <div
                data-testid="desktop-personal-helper-slot"
                className="flex justify-center pointer-events-none"
              >
                {desktopHelperSlot}
              </div>
            ) : null
          ) : (
            <div
              data-testid="desktop-floating-section-pill"
              style={{ animationDelay: '0.7s' }}
              className="youtumax-float-pill inline-flex items-center gap-2 h-10 px-4 rounded-full bg-[#111419]/65 backdrop-blur-xl border border-white/[0.10] shadow-[0_8px_28px_rgba(0,0,0,0.45)]"
            >
              {desktopStandaloneMeta.step && (
                <span className="font-mono text-[11px] text-[#F59E0B] tabular-nums">
                  {desktopStandaloneMeta.step}
                </span>
              )}
              <span className="text-xs font-semibold tracking-tight text-[#F8FAFC] whitespace-nowrap">
                {desktopStandaloneMeta.label}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Layer 3: Right Matching Floating Translucent Glass Utility Icons */}
      <div className="absolute right-5 top-3 z-20 pointer-events-auto">
        <div className="flex items-center gap-2 shrink-0">
          {onOpenQuickJump && (
            <div className="relative group">
              <button
                type="button"
                data-testid="global-search-btn"
                onClick={onOpenQuickJump}
                aria-label="Search (⌘K)"
                style={{ animationDelay: '1.4s' }}
                className="youtumax-float-pill w-10 h-10 rounded-full bg-[#111419]/65 backdrop-blur-xl border border-white/[0.10] hover:border-white/[0.22] text-[#A1A1AA] hover:text-[#F8FAFC] shadow-[0_8px_24px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/70"
              >
                <Search className="w-4 h-4 transition-transform duration-150 ease-out group-hover:scale-110 group-active:scale-90" />
              </button>
              <div
                role="tooltip"
                className="pointer-events-none absolute top-[calc(100%+8px)] right-0 z-50 px-2.5 py-1 rounded-lg bg-[#0B0D10]/95 backdrop-blur-md border border-white/[0.12] text-[11px] font-medium text-[#F8FAFC] shadow-xl whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150"
              >
                Search <span className="font-mono text-[#71717A] ml-1">⌘K</span>
              </div>
            </div>
          )}

          <div ref={quickCreateMenuRef} className="relative group">
            <button
              type="button"
              data-testid="global-quick-note-btn"
              onClick={() => {
                if (onOpenQuickIgStories) {
                  setAccountMenuOpen(false);
                  setQuickCreateMenuOpen((open) => !open);
                } else {
                  onOpenQuickNote();
                }
              }}
              aria-label={onOpenQuickIgStories ? 'Quick Create' : 'Quick Note'}
              aria-expanded={onOpenQuickIgStories ? quickCreateMenuOpen : undefined}
              aria-haspopup={onOpenQuickIgStories ? 'menu' : undefined}
              style={{
                animationDelay: '1.8s',
                animationPlayState: quickCreateMenuOpen ? 'paused' : undefined,
              }}
              className={`youtumax-float-pill w-10 h-10 rounded-full bg-[#111419]/65 backdrop-blur-xl border text-[#F8FAFC] shadow-[0_8px_24px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/70 ${
                quickCreateMenuOpen
                  ? 'border-amber-500/60'
                  : 'border-white/[0.10] hover:border-amber-500/45'
              }`}
            >
              <Plus className="w-4 h-4 text-[#F59E0B] transition-transform duration-150 ease-out group-hover:scale-110 group-active:scale-90" />
            </button>
            {!quickCreateMenuOpen && (
              <div
                role="tooltip"
                className="pointer-events-none absolute top-[calc(100%+8px)] right-0 z-50 px-2.5 py-1 rounded-lg bg-[#0B0D10]/95 backdrop-blur-md border border-white/[0.12] text-[11px] font-medium text-[#F8FAFC] shadow-xl whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150"
              >
                {onOpenQuickIgStories ? 'Quick Create' : 'Quick Note'}
              </div>
            )}
            {onOpenQuickIgStories && quickCreateMenuOpen && (
              <div
                role="menu"
                data-testid="desktop-quick-create-menu"
                className="absolute top-[calc(100%+10px)] right-0 z-50 w-56 rounded-2xl bg-[#111419]/95 backdrop-blur-xl border border-white/[0.12] shadow-[0_18px_48px_rgba(0,0,0,0.65)] p-1.5 text-left space-y-1"
              >
                <button
                  type="button"
                  role="menuitem"
                  data-testid="quick-create-menu-note"
                  onClick={() => {
                    setQuickCreateMenuOpen(false);
                    onOpenQuickNote();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs text-zinc-200 hover:bg-white/[0.06] hover:text-white cursor-pointer transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-[#F8FAFC]">Quick Note</div>
                    <div className="text-[11px] text-[#71717A]">Capture idea, photo, or reminder</div>
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="quick-create-menu-ig-stories"
                  onClick={() => {
                    setQuickCreateMenuOpen(false);
                    onOpenQuickIgStories();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs text-zinc-200 hover:bg-white/[0.06] hover:text-white cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-[#F8FAFC]">Quick IG Stories</div>
                    <div className="text-[11px] text-[#71717A]">Daily sparks or repurpose content</div>
                  </div>
                </button>
              </div>
            )}
          </div>

          {onOpenQuickIgStories && (
            <div className="relative group hidden md:inline-flex">
              <button
                type="button"
                data-testid="global-quick-ig-stories-btn"
                onClick={onOpenQuickIgStories}
                aria-label="Quick IG Stories"
                style={{ animationDelay: '2.0s' }}
                className="youtumax-float-pill w-10 h-10 rounded-full bg-[#111419]/65 backdrop-blur-xl border border-white/[0.09] hover:border-[#F59E0B]/50 hover:shadow-[0_0_16px_rgba(245,158,11,0.22)] text-[#F8FAFC] shadow-[0_8px_24px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer transition-all duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/70"
              >
                <svg
                  className="w-4 h-4 text-[#F59E0B] transition-transform duration-150 ease-out group-hover:scale-110 group-active:scale-90"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9" strokeDasharray="3.5 3.5" />
                  <path d="M12 7.5l1.1 2.9 2.9 1.1-2.9 1.1L12 15.5l-1.1-2.9L8 11.5l2.9-1.1z" fill="currentColor" stroke="none" />
                </svg>
              </button>
              <div
                role="tooltip"
                className="pointer-events-none absolute top-[calc(100%+8px)] right-0 z-50 px-2.5 py-1 rounded-lg bg-[#0B0D10]/95 backdrop-blur-md border border-white/[0.12] text-[11px] font-medium text-[#F8FAFC] shadow-xl whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150"
              >
                Quick IG Stories
              </div>
            </div>
          )}

          {onOpenImageNoteCapture && (
            <button
              type="button"
              data-testid="global-capture-note-btn"
              onClick={onOpenImageNoteCapture}
              aria-label="Capture Note"
              className="hidden md:inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full bg-[#111419]/65 backdrop-blur-xl border border-white/[0.09] hover:border-[#F59E0B]/50 hover:shadow-[0_0_16px_rgba(245,158,11,0.20)] text-xs font-medium text-[#F8FAFC] shadow-[0_8px_24px_rgba(0,0,0,0.4)] cursor-pointer transition-all duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/70 whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
              <span>Capture Note</span>
            </button>
          )}

          <div className="relative group">
            <button
              type="button"
              data-testid="global-ai-agent-btn"
              onClick={onToggleAiAgent}
              aria-label={aiAgentOpen ? 'Close AI Agent' : 'Open AI Agent'}
              aria-pressed={aiAgentOpen}
              style={{ animationDelay: '2.2s' }}
              className={`youtumax-float-pill relative w-10 h-10 rounded-full backdrop-blur-xl border shadow-[0_8px_24px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/70 ${
                aiAgentOpen
                  ? 'bg-[#F59E0B] border-[#F59E0B] text-[#0B0D10] shadow-[0_0_20px_rgba(245,158,11,0.35)]'
                  : 'bg-[#111419]/65 border-amber-500/35 text-[#F59E0B] hover:border-amber-500/65 hover:bg-amber-500/15'
              }`}
            >
              <Sparkles className="w-4 h-4 transition-transform duration-150 ease-out group-hover:scale-110 group-active:scale-90" />
              {linkedAssetsCount > 0 && (
                <span
                  className={`absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full font-mono text-[10px] font-semibold tabular-nums flex items-center justify-center border ${
                    aiAgentOpen
                      ? 'bg-[#0B0D10] text-[#F59E0B] border-[#F59E0B]'
                      : 'bg-[#F59E0B] text-[#0B0D10] border-[#0B0D10]'
                  }`}
                >
                  {linkedAssetsCount}
                </span>
              )}
            </button>
            <div
              role="tooltip"
              className="pointer-events-none absolute top-[calc(100%+8px)] right-0 z-50 px-2.5 py-1 rounded-lg bg-[#0B0D10]/95 backdrop-blur-md border border-white/[0.12] text-[11px] font-medium text-[#F8FAFC] shadow-xl whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150"
            >
              {aiAgentOpen ? 'Close AI Agent' : 'AI Agent'}
            </div>
          </div>

          {/* Compact Floating Glass Account / Cloud Sync Pill + Popover */}
          <div ref={accountMenuRef} className="relative group">
            <button
              type="button"
              data-testid="global-account-menu-btn"
              onClick={() => setAccountMenuOpen((open) => !open)}
              aria-label="Account and Cloud Sync"
              aria-expanded={accountMenuOpen}
              aria-haspopup="menu"
              style={{
                animationDelay: '2.6s',
                animationPlayState: accountMenuOpen ? 'paused' : undefined,
              }}
              className={`youtumax-float-pill relative w-10 h-10 rounded-full bg-[#111419]/65 backdrop-blur-xl border shadow-[0_8px_24px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/70 ${
                accountMenuOpen
                  ? 'border-white/[0.28] text-[#F8FAFC]'
                  : 'border-white/[0.10] text-[#D4D4D8] hover:border-white/[0.22] hover:text-[#F8FAFC]'
              }`}
            >
              {userEmail || creatorDisplayName ? (
                <span className="text-xs font-semibold tracking-tight transition-transform duration-150 ease-out group-hover:scale-110 group-active:scale-90">
                  {userInitial}
                </span>
              ) : (
                <User className="w-4 h-4 transition-transform duration-150 ease-out group-hover:scale-110 group-active:scale-90" />
              )}
              <span
                aria-hidden="true"
                className={`absolute bottom-1 right-1 w-2 h-2 rounded-full ring-2 ring-[#111419] ${
                  pendingCloudSyncCount > 0
                    ? 'bg-[#F59E0B]'
                    : cloudSynced
                      ? 'bg-emerald-400'
                      : 'bg-zinc-500'
                }`}
              />
            </button>

            {!accountMenuOpen && (
              <div
                role="tooltip"
                className="pointer-events-none absolute top-[calc(100%+8px)] right-0 z-50 px-2.5 py-1 rounded-lg bg-[#0B0D10]/95 backdrop-blur-md border border-white/[0.12] text-[11px] font-medium text-[#F8FAFC] shadow-xl whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150"
              >
                Account &amp; Sync
              </div>
            )}

            {accountMenuOpen && (
              <div
                role="menu"
                data-testid="global-account-popover"
                className="absolute top-[calc(100%+10px)] right-0 z-50 w-64 rounded-2xl bg-[#111419]/95 backdrop-blur-xl border border-white/[0.12] shadow-[0_18px_48px_rgba(0,0,0,0.65)] p-3 text-left"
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
      className="h-[100dvh] overflow-hidden relative flex w-full max-w-full bg-[#0B0D10] text-[#F8FAFC]"
    >
      {/* =========================================================
          DESKTOP FLOATING GLASS LEFT ICON DOCK (>= 768px)
          ========================================================= */}
      <FloatingNavDock
        activeDockId={activeDockId}
        onSelectDockItem={handleDockItemClick}
        dueReminderCount={dueReminderCount}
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
              : `flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-none relative ${
                  isVideoRadarVisible
                    ? 'snap-y snap-mandatory md:snap-none max-md:scroll-pb-[calc(var(--bottom-nav-height,64px)+env(safe-area-inset-bottom,0px))] [-webkit-overflow-scrolling:touch]'
                    : ''
                }`
          }
        >
          {/* Stop 0 Top Snap Anchor (Mobile Discover -> VideoRadar only: keeps scrollTop = 0 resting stop cleanly unlocked) */}
          {isVideoRadarVisible && !fullViewportContent && (
            <div
              aria-hidden="true"
              data-testid="videoradar-top-snap-anchor"
              className="h-px -mb-px w-full shrink-0 pointer-events-none snap-start md:snap-align-none"
            />
          )}

          {/* MOBILE UPPER HEADER & SUB-TAB BAR (VideoRadar: normal scroll flow; Other Views: scroll-reveal sticky) */}
          <div
            ref={headerRef}
            data-testid="workspace-scroll-reveal-header"
            data-header-hidden="false"
            className={`${
              fullViewportContent
                ? 'absolute top-0 inset-x-0'
                : isVideoRadarVisible
                  ? 'relative max-md:snap-start'
                  : 'sticky top-0'
            } ${!fullBleedDesktopCanvas ? 'md:hidden ' : ''}${LAYER_CLASS.APP_CHROME} shrink-0 bg-[#0B0D10]/95 backdrop-blur-md border-b border-white/[0.08] md:bg-transparent md:backdrop-blur-none md:border-b-0 md:pointer-events-none transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none will-change-transform translate-y-0 opacity-100 pointer-events-auto data-[header-hidden=true]:-translate-y-full data-[header-hidden=true]:opacity-0 data-[header-hidden=true]:pointer-events-none`}
          >
            {fullBleedDesktopCanvas ? desktopHeaderBar : null}


            {/* MOBILE 2-ROW TOP BAR (< 768px) */}
            <header className="md:hidden pt-[env(safe-area-inset-top,0px)]">
              {/* Row 1: Clickable Brand Logo + Section Title | Search, + Note, AI Agent, Account */}
              <div className="h-[52px] px-3 flex items-center justify-between gap-2 min-w-0">
                <button
                  type="button"
                  data-testid="mobile-brand-pill"
                  onClick={triggerBrandLogoReset}
                  aria-label="YouTuMax — Jump to top and load fresh VideoRadar"
                  title="YouTuMax — Load fresh VideoRadar"
                  className="flex items-center gap-2 min-w-0 min-h-[38px] pr-1.5 rounded-lg text-left hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/70"
                >
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.12] bg-[#0B0D10] shrink-0">
                    <svg
                      className="h-3.5 w-3.5 text-amber-500"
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
                      <circle cx="12" cy="12" r="2.2" fill="#F59E0B" stroke="none" />
                    </svg>
                  </div>
                  <span className="text-sm font-semibold tracking-tight text-[#F8FAFC] truncate">
                    {sectionMeta.label}
                  </span>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  {onOpenQuickJump && (
                    <button
                      type="button"
                      data-testid="mobile-search-btn"
                      onClick={onOpenQuickJump}
                      aria-label="Search workspace"
                      className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg border border-white/[0.1] bg-[#0B0D10] text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
                    >
                      <Search className="w-4 h-4 shrink-0" />
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="mobile-quick-note-btn"
                    onClick={onOpenQuickNote}
                    aria-label="New Quick Note"
                    className="inline-flex items-center justify-center gap-1 min-h-[40px] min-w-[40px] px-2 rounded-lg border border-white/[0.1] bg-[#0B0D10] text-xs font-medium text-[#F8FAFC] whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Note</span>
                  </button>

                  {!hideAiAgentTrigger && (
                    <button
                      type="button"
                      data-testid="mobile-ai-agent-btn"
                      onClick={onToggleAiAgent}
                      aria-label="Open AI Agent"
                      aria-pressed={aiAgentOpen}
                      className={`inline-flex items-center justify-center gap-1 min-h-[40px] min-w-[40px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                        aiAgentOpen
                          ? 'bg-[#F59E0B] text-[#0B0D10]'
                          : 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>AI Agent</span>
                      {linkedAssetsCount > 0 && (
                        <span className="font-mono text-[10px] tabular-nums">
                          {linkedAssetsCount}
                        </span>
                      )}
                    </button>
                  )}

                  <div ref={mobileAccountMenuRef} className="relative">
                    <button
                      type="button"
                      data-testid="mobile-account-menu-btn"
                      onClick={() => setAccountMenuOpen((open) => !open)}
                      aria-label="Account and Cloud Sync"
                      aria-expanded={accountMenuOpen}
                      aria-haspopup="menu"
                      className={`relative inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg border bg-[#0B0D10] cursor-pointer ${
                        accountMenuOpen
                          ? 'border-white/[0.28] text-[#F8FAFC]'
                          : 'border-white/[0.1] text-[#D4D4D8]'
                      }`}
                    >
                      {userEmail || creatorDisplayName ? (
                        <span className="text-xs font-semibold tracking-tight">{userInitial}</span>
                      ) : (
                        <User className="w-4 h-4" />
                      )}
                      <span
                        aria-hidden="true"
                        className={`absolute bottom-1 right-1 w-2 h-2 rounded-full ring-2 ring-[#0B0D10] ${
                          pendingCloudSyncCount > 0
                            ? 'bg-[#F59E0B]'
                            : cloudSynced
                              ? 'bg-emerald-400'
                              : 'bg-zinc-500'
                        }`}
                      />
                    </button>

                    {accountMenuOpen && (
                      <div
                        role="menu"
                        data-testid="mobile-account-popover"
                        className="absolute top-[calc(100%+8px)] right-0 z-50 w-64 rounded-2xl bg-[#111419]/95 backdrop-blur-xl border border-white/[0.12] shadow-[0_18px_48px_rgba(0,0,0,0.65)] p-3 text-left"
                      >
                        {renderAccountPopoverContent()}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 2: Horizontally Scrollable Sub-Tab Pill Strip (tighter mobile padding so all 4 Vault tabs fit cleanly) */}
              {currentSubTabs.length > 0 && (
                <div
                  role="tablist"
                  aria-label={`${sectionMeta.label} sub-navigation`}
                  className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto scrollbar-none px-3 pb-2.5 pt-0.5"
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
                        onClick={() => onSelectSubTab(activeSection, tab.id)}
                        className={`min-h-[34px] px-2.5 sm:px-3 py-1 rounded-full text-[11px] sm:text-xs font-medium whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#F59E0B] border-[#F59E0B] text-[#0B0D10] font-semibold'
                            : 'bg-[#0B0D10] border-white/[0.08] text-[#A1A1AA]'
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

          {/* Desktop-only (>= 768px) Centered Named Personal AI Helper Pill (Full-Bleed Canvas Overlay) */}
          {desktopHelperSlot && fullBleedDesktopCanvas && (
            <div
              data-testid="desktop-personal-helper-slot"
              className="hidden md:flex justify-center absolute top-[62px] inset-x-0 z-[45] pointer-events-none md:pl-36 md:pr-52 lg:pr-6 xl:px-36"
            >
              {desktopHelperSlot}
            </div>
          )}

          {/* Desktop-only (>= 768px) Centered Named Personal AI Helper Pill (Normal Scrolled Pages) */}
          {desktopHelperSlot && !isCarouselsSection && !fullViewportContent && !fullBleedDesktopCanvas && (
            <div
              data-testid="desktop-personal-helper-slot"
              className={`hidden md:flex justify-center w-full relative z-[35] pt-0.5 pb-1.5 pointer-events-none transition-[padding] duration-200 ease-out motion-reduce:transition-none ${
                shiftForRightAgentDrawer
                  ? 'md:pl-24 md:pr-[452px] xl:pl-24 xl:pr-[452px]'
                  : 'md:pl-36 md:pr-52 lg:pr-6 xl:px-36'
              }`}
            >
              {desktopHelperSlot}
            </div>
          )}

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
                        ? 'md:pl-24 md:pr-[452px] xl:pl-24 xl:pr-[452px]'
                        : isCarouselsSection
                          ? 'md:pl-28 md:pr-6'
                          : 'md:pl-36 md:pr-6 xl:px-36'
                    }`
                  : `min-w-0 flex flex-col transition-[padding] duration-200 ease-out motion-reduce:transition-none ${
                      shiftForRightAgentDrawer
                        ? 'md:pl-24 md:pr-[452px] xl:pl-24 xl:pr-[452px]'
                        : isCarouselsSection
                          ? 'md:pl-28 md:pr-6 xl:px-32'
                          : 'md:pl-36 md:pr-6 xl:px-36'
                    }`
            }
          >
            {/* Desktop-only (>= 768px) Centered Named Personal AI Helper Pill (Non-Full-Bleed Full-Viewport Studio Views) */}
            {desktopHelperSlot && !isCarouselsSection && fullViewportContent && !fullBleedDesktopCanvas && (
              <div
                data-testid="desktop-personal-helper-slot"
                className="hidden md:flex justify-center shrink-0 w-full relative z-[35] pt-0.5 pb-1.5 pointer-events-none"
              >
                {desktopHelperSlot}
              </div>
            )}

            {banners}

            <div
              id="studio-tour-content-stage"
              className={
                fullViewportContent
                  ? 'relative z-10 flex-1 min-h-0 flex flex-col overflow-hidden pb-[calc(72px+env(safe-area-inset-bottom))] md:pb-0'
                  : 'relative z-10 flex-1 min-w-0 pb-[calc(76px+env(safe-area-inset-bottom))] md:pb-6'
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
          MOBILE FIXED BOTTOM NAVIGATION BAR (< 768px) — UNCHANGED
          ========================================================= */}
      <nav
        aria-label="Mobile workspace navigation"
        data-testid="workspace-mobile-bottom-nav"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#111419]/95 backdrop-blur-md border-t border-white/[0.08]"
        style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
      >
        <div className="grid grid-cols-5 items-center pt-1.5 px-1">
          {PRIMARY_STEPS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`mobile-nav-${item.id}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  if (item.id === 'discover') {
                    handleDiscoverTabPress(true);
                  } else {
                    onSelectSection(item.id);
                  }
                }}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-lg transition-colors cursor-pointer ${
                  isActive ? 'text-[#F59E0B]' : 'text-[#A1A1AA]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            data-testid="mobile-nav-dna"
            aria-current={activeSection === 'dna' ? 'page' : undefined}
            onClick={() => onSelectSection('dna')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-lg transition-colors cursor-pointer ${
              activeSection === 'dna' ? 'text-[#F59E0B]' : 'text-[#A1A1AA]'
            }`}
          >
            <Dna className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
              DNA
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
};
