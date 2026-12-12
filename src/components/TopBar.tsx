import React, { useRef, useState } from 'react';
import type { AuthUser as User } from '../types/auth';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Clock,
  Keyboard,
  Maximize2,
  Menu,
  Minimize2,
  MoreHorizontal,
  Plus,
  Search,
  Share2,
  Sparkles,
} from 'lucide-react';
import { LAYER_CLASS } from '../utils/layerScale';
import { AnchoredPopover } from './OverlayPortal';
import type { ReasoningLevel, VideoAnalysisJobState } from '../types/script';
import type { StudioTab } from '../utils/mobileNavUtils';
import type { OverallSystemStatus } from '../hooks/useSystemHealth';
import { formatGuestCountdown, isGuestSessionWarning } from '../utils/guestSessionUtils';
import { useLinkedAgentAssets } from '../utils/ecosystemBus';

export type ActiveTab = StudioTab;

export interface TopBarBoardSummary {
  id: string;
  title: string;
}

interface TopBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onSelectLibrarySubTab?: (subTab: 'vault' | 'hooks' | 'dm-inbox' | 'docs') => void;
  onNewScript: () => void;
  user: User | null;
  isSigningIn: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  analyzerJob?: VideoAnalysisJobState | null;
  hasUnreadAnalysis?: boolean;
  dueReminderCount?: number;
  reasoningLevel: ReasoningLevel;
  onChangeReasoningLevel: (level: ReasoningLevel) => void;
  onOpenSettings?: () => void;
  onStartTour?: () => void;
  copilotOpen?: boolean;
  onToggleCopilot?: () => void;
  mobileBackLabel?: string | null;
  canMobileGoBack?: boolean;
  currentMobileLocationLabel?: string;
  onMobileBack?: () => void;
  guestRemainingMs?: number | null;
  onExitGuest?: () => Promise<void> | void;
  advancedMode?: boolean;
  // Stitch Unified Top Bar props
  onOpenDrawer?: () => void;
  onOpenQuickJump?: () => void;
  systemStatus?: OverallSystemStatus;
  boards?: TopBarBoardSummary[];
  activeBoardId?: string;
  onSelectBoard?: (boardId: string) => void;
  onCreateBoard?: () => void;
  onShareBoard?: () => void;
  onOpenShortcuts?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  pageTitleOverride?: string;
}

const CONDENSED_PAGE_TITLES: Record<ActiveTab, string> = {
  aiboard: 'AI AGENT BOARD',
  home: 'SCHEDULE & FOCUS',
  schedule: 'SCHEDULE & FOCUS',
  notes: 'PRIORITY NOTES',
  brainstorm: 'BRAINSTORM',
  studio: 'SCRIPT STUDIO',
  storyboard: 'STORYBOARD',
  carousels: 'CAROUSELS',
  scenes: 'AI AGENT BOARD',
  sound: 'SOUND LAB',
  director: 'AI AGENT BOARD',
  videoradar: 'VIDEORADAR',
  tracked: 'TRACKED CHANNELS',
  library: 'SAVED VAULT & HOOKS',
  vault: 'SAVED VAULT & HOOKS',
  analyzer: 'VIDEO ANALYZER',
  performance: 'MY CHANNEL',
  profile: 'PROFILE & BRAND DNA',
  'system-status': 'SYSTEM STATUS',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  copilotOpen = false,
  onToggleCopilot,
  user,
  guestRemainingMs = null,
  onExitGuest,
  onOpenDrawer,
  onOpenQuickJump,
  systemStatus = 'healthy',
  boards = [],
  activeBoardId,
  onSelectBoard,
  onCreateBoard,
  onShareBoard,
  onOpenShortcuts,
  isFullscreen = false,
  onToggleFullscreen,
  pageTitleOverride,
}) => {
  const [boardMenuOpen, setBoardMenuOpen] = useState(false);
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const boardBtnRef = useRef<HTMLButtonElement | null>(null);
  const overflowBtnRef = useRef<HTMLButtonElement | null>(null);

  const linkedAssetsCount = useLinkedAgentAssets().length;
  const isStrategyBoard = activeTab === 'aiboard';
  const activeBoard = boards.find((b) => b.id === activeBoardId) || boards[0];
  const isGuestMode = !user && typeof guestRemainingMs === 'number';
  const guestCountdown = isGuestMode ? formatGuestCountdown(guestRemainingMs) : null;
  const guestWarning = isGuestMode && isGuestSessionWarning(guestRemainingMs);

  const healthDotColor =
    systemStatus === 'healthy'
      ? 'bg-[#38B27A]'
      : systemStatus === 'degraded'
        ? 'bg-[#E89D3C]'
        : systemStatus === 'offline'
          ? 'bg-[#E04F4F]'
          : systemStatus === 'auth-required'
            ? 'bg-[#E89D3C]'
            : 'bg-[#8D99A6] animate-pulse';

  const healthText =
    systemStatus === 'healthy'
      ? 'Systems OK'
      : systemStatus === 'degraded'
        ? 'Degraded'
        : systemStatus === 'offline'
          ? 'Offline'
          : systemStatus === 'auth-required'
            ? 'Sign In'
            : 'Checking';

  const condensedTitle =
    pageTitleOverride || CONDENSED_PAGE_TITLES[activeTab] || 'STUDIO';

  return (
    <header
      className={`sticky top-0 ${LAYER_CLASS.APP_CHROME} pt-safe-notch px-safe bg-[#13181E] border-b border-[#222B35] h-14 shrink-0`}
    >
      <div className="h-full px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-4">
        {/* LEFT ZONE */}
        <div className="flex items-center gap-2 min-w-0 shrink-0 max-w-[46vw] sm:max-w-[38vw]">
          <button
            type="button"
            data-testid="topbar-drawer-btn"
            onClick={() => onOpenDrawer?.()}
            aria-label="Open navigation menu"
            className="p-2 rounded-[6px] text-[#C2CBD4] hover:text-[#F3F5F7] hover:bg-[#192029] transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>

          {isStrategyBoard ? (
            <div className="flex items-center gap-1 min-w-0">
              {/* Board Switcher Dropdown */}
              <button
                ref={boardBtnRef}
                type="button"
                data-testid="topbar-board-switcher"
                aria-expanded={boardMenuOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setOverflowMenuOpen(false);
                  setBoardMenuOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] bg-[#0B0E11] border border-[#222B35] hover:border-[#2E3A47] text-[13px] font-medium text-[#F3F5F7] transition-colors cursor-pointer min-w-0"
              >
                <span className="truncate max-w-[140px] sm:max-w-[200px]">
                  {activeBoard?.title || 'AI Agent Board'}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[#8D99A6] shrink-0" />
              </button>

              <AnchoredPopover
                isOpen={boardMenuOpen}
                anchorRef={boardBtnRef}
                onClose={() => setBoardMenuOpen(false)}
                overlayId="topbar-board-switcher-menu"
                preferredSide="bottom"
                preferredAlign="start"
                offset={8}
                estimatedWidth={260}
                estimatedHeight={240}
                role="menu"
                ariaLabel="Switch AI Agent Board"
                className="w-64 bg-[#13181E]/95 backdrop-blur-md border border-[#222B35] rounded-[10px] p-1.5 shadow-2xl space-y-0.5"
              >
                <div className="px-2.5 py-1.5 font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#5B6773]">
                  AI AGENT BOARDS
                </div>
                <div className="max-h-56 overflow-y-auto space-y-0.5">
                  {boards.map((board) => {
                    const isSelected = board.id === activeBoard?.id;
                    return (
                      <button
                        key={board.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onSelectBoard?.(board.id);
                          setBoardMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[6px] text-[13px] text-left cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#123138] text-[#F3F5F7] border border-[#1D4D57]'
                            : 'text-[#C2CBD4] hover:bg-[#192029] hover:text-[#F3F5F7] border border-transparent'
                        }`}
                      >
                        <span className="truncate font-medium">{board.title}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-[#38B27A] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                {onCreateBoard && (
                  <div className="pt-1 mt-1 border-t border-[#222B35]">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onCreateBoard();
                        setBoardMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-[6px] text-[12px] font-medium text-[#E89D3C] hover:bg-[#192029] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New AI Agent Board</span>
                    </button>
                  </div>
                )}
              </AnchoredPopover>

              {/* Overflow Menu (•••) */}
              <button
                ref={overflowBtnRef}
                type="button"
                data-testid="topbar-board-overflow"
                aria-label="Board actions"
                aria-expanded={overflowMenuOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setBoardMenuOpen(false);
                  setOverflowMenuOpen((prev) => !prev);
                }}
                className="p-1.5 rounded-[6px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-[#192029] transition-colors cursor-pointer shrink-0"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              <AnchoredPopover
                isOpen={overflowMenuOpen}
                anchorRef={overflowBtnRef}
                onClose={() => setOverflowMenuOpen(false)}
                overlayId="topbar-board-overflow-menu"
                preferredSide="bottom"
                preferredAlign="start"
                offset={8}
                estimatedWidth={210}
                estimatedHeight={150}
                role="menu"
                ariaLabel="Board actions"
                className="w-52 bg-[#13181E] border border-[#222B35] rounded-[10px] p-1.5 shadow-2xl space-y-0.5"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onShareBoard?.();
                    setOverflowMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[6px] text-[13px] text-[#D6DEE6] hover:bg-[#192029] cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#8D99A6]" />
                  <span>Share Board Snapshot</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onToggleFullscreen?.();
                    setOverflowMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[6px] text-[13px] text-[#D6DEE6] hover:bg-[#192029] cursor-pointer"
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-3.5 h-3.5 text-[#8D99A6]" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5 text-[#8D99A6]" />
                  )}
                  <span>{isFullscreen ? 'Exit Full Screen' : 'Full Screen'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onOpenShortcuts?.();
                    setOverflowMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[6px] text-[13px] text-[#D6DEE6] hover:bg-[#192029] cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Keyboard className="w-3.5 h-3.5 text-[#8D99A6]" />
                    <span>Keyboard Shortcuts</span>
                  </span>
                  <span className="font-mono text-[10px] text-[#8D99A6]">?</span>
                </button>
              </AnchoredPopover>
            </div>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                data-testid="topbar-back-board"
                onClick={() => onSelectTab('aiboard')}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[6px] text-[12px] font-medium text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-[#192029] transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">AI Agent Board</span>
              </button>
              <span className="text-[#36424E] text-sm hidden sm:inline">/</span>
              <span
                data-testid="topbar-page-title"
                className="font-label text-[16px] font-bold uppercase tracking-[0.06em] text-[#F3F5F7] truncate"
              >
                {condensedTitle}
              </span>
            </div>
          )}
        </div>

        {/* CENTER ZONE: Slim Quick Jump Trigger */}
        <div className="hidden md:flex flex-1 justify-center px-2">
          <button
            type="button"
            data-testid="topbar-quick-jump-btn"
            onClick={() => onOpenQuickJump?.()}
            className="w-full max-w-[380px] h-9 px-3 rounded-[6px] bg-[#0B0E11] border border-[#222B35] hover:border-[#2E3A47] flex items-center justify-between gap-2 text-[#8D99A6] hover:text-[#D6DEE6] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0 text-[12px]">
              <Search className="w-3.5 h-3.5 shrink-0 text-[#5B6773]" />
              <span className="truncate">Jump to view, script, or Reel...</span>
            </span>
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[4px] bg-[#13181E] border border-[#222B35] text-[#8D99A6] shrink-0">
              ⌘K
            </span>
          </button>
        </div>

        {/* RIGHT ZONE: Guest badge (when active), Health Dot, AI Agent Pill */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="topbar-quick-jump-mobile-btn"
            onClick={() => onOpenQuickJump?.()}
            aria-label="Quick Jump (Command + K)"
            className="md:hidden p-2 rounded-[6px] bg-[#0B0E11] border border-[#222B35] text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer"
          >
            <Search className="w-4 h-4" />
          </button>

          {isGuestMode && guestCountdown && (
            <button
              type="button"
              data-testid="guest-countdown-badge"
              onClick={() => onExitGuest?.()}
              title="Temporary 30-min Guest Session (click to exit or open Profile to sign in)"
              className={`hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-[6px] border text-[11px] font-mono tabular-nums cursor-pointer ${
                guestWarning
                  ? 'bg-[#261D12] border-[#E89D3C]/50 text-[#E89D3C]'
                  : 'bg-[#0B0E11] border-[#222B35] text-[#8D99A6] hover:text-[#F3F5F7]'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span data-testid="guest-countdown-time">{guestCountdown}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="topbar-health-btn"
            onClick={() => onSelectTab('system-status')}
            title="View System Status diagnostics"
            aria-label={`System status: ${healthText}`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] bg-[#0B0E11] border border-[#222B35] hover:border-[#2E3A47] text-[12px] text-[#C2CBD4] hover:text-[#F3F5F7] transition-colors cursor-pointer"
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${healthDotColor}`} />
            <span className="hidden lg:inline font-mono text-[11px]">{healthText}</span>
          </button>

          {onToggleCopilot && (
            <button
              type="button"
              data-testid="topbar-copilot-btn"
              onClick={onToggleCopilot}
              aria-pressed={copilotOpen}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border text-[13px] font-medium font-body transition-colors cursor-pointer whitespace-nowrap ${
                copilotOpen
                  ? 'bg-[#123138] border-[#1D4D57] text-[#F3F5F7]'
                  : linkedAssetsCount > 0
                    ? 'bg-[#123138]/70 border-[#E89D3C]/55 text-[#F3F5F7] hover:border-[#E89D3C]'
                    : 'bg-[#0B0E11] border-[#222B35] text-[#D6DEE6] hover:border-[#E89D3C]/60 hover:text-[#F3F5F7]'
              }`}
            >
              <Sparkles
                className={`w-3.5 h-3.5 ${
                  copilotOpen || linkedAssetsCount > 0 ? 'text-[#E89D3C]' : 'text-[#8D99A6]'
                }`}
              />
              <span>AI Agent</span>
              {linkedAssetsCount > 0 && (
                <span
                  data-testid="topbar-agent-linked-count"
                  className="font-mono text-[11px] tabular-nums text-[#E89D3C] pl-0.5"
                >
                  · {linkedAssetsCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
