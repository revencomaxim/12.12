import React from 'react';
import {
  BarChart3,
  Compass,
  Layers,
  LogIn,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
} from 'lucide-react';
import { LAYER_CLASS } from '../../utils/layerScale';
import { useBillingWallet } from '../../contexts/BillingWalletContext';
import type { TopDestinationId } from './workspaceNavigation';

export interface FloatingNavDockProps {
  activeDestination: TopDestinationId;
  onSelectDestination: (destination: TopDestinationId) => void;
  onNewReel: () => void;
  onOpenCommandPalette: () => void;
  onOpenPlanBilling: () => void;
  onOpenSettings?: () => void;
  onSignOut?: () => void;
  onSignIn?: () => void;
  creatorDisplayName?: string | null;
  creatorHandle?: string | null;
  userEmail?: string | null;
  isGuestSession?: boolean;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

const MAIN_NAV_ITEMS: ReadonlyArray<{
  id: Exclude<TopDestinationId, 'style'>;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'projects', label: 'Projects', icon: Layers },
  { id: 'insights', label: 'Insights', icon: BarChart3 },
];

function formatSidebarPlanBadge(wallet: ReturnType<typeof useBillingWallet>): string {
  if (wallet.isUnlimitedOwner) return '∞ Owner';
  if (wallet.isReverseTrial) {
    return `Pro Preview · ${Math.max(1, wallet.trialDaysRemaining)}d left`;
  }
  const tierLabels: Record<string, string> = {
    free: 'Free',
    starter: 'Starter',
    pro: 'Pro',
    studio: 'Studio',
  };
  const label = tierLabels[wallet.planTier] || 'Plan';
  return `${label} · ${wallet.totalCredits.toLocaleString()} cr`;
}

export const FloatingNavDock: React.FC<FloatingNavDockProps> = ({
  activeDestination,
  onSelectDestination,
  onNewReel,
  onOpenCommandPalette,
  onOpenPlanBilling,
  onOpenSettings,
  onSignOut,
  onSignIn,
  creatorDisplayName,
  creatorHandle,
  userEmail,
  isGuestSession = false,
  collapsed = false,
  onToggleCollapsed,
}) => {
  const wallet = useBillingWallet();
  const planBadgeText = formatSidebarPlanBadge(wallet);
  const userInitial = (creatorDisplayName || creatorHandle || userEmail || 'Y')
    .replace(/^@/, '')
    .trim()
    .charAt(0)
    .toUpperCase() || 'Y';

  const isExpanded = !collapsed;
  const isStyleActive = activeDestination === 'style';

  return (
    <aside
      aria-label="Workspace sidebar"
      data-testid="workspace-floating-dock"
      data-rail-collapsed={collapsed ? 'true' : 'false'}
      className={`hidden md:flex shrink-0 flex-col h-[100dvh] relative ${LAYER_CLASS.APP_CHROME} bg-[#08090a] border-r border-white/[0.08] select-none transition-[width] duration-150 ease-out ${
        collapsed ? 'w-[64px]' : 'w-[64px] lg:w-[220px]'
      }`}
    >
      {/* Top Brand + Collapse Toggle */}
      <div
        className={`flex items-center h-16 px-3 shrink-0 ${
          collapsed ? 'justify-center' : 'justify-center lg:justify-between'
        }`}
      >
        <button
          type="button"
          data-testid="sidebar-brand-btn"
          onClick={() => onSelectDestination('explore')}
          aria-label="YouTuMax — Go to Explore"
          className="inline-flex items-center gap-2.5 min-w-0 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 cursor-pointer"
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
          {isExpanded && (
            <span className="hidden lg:inline text-[14px] font-semibold tracking-tight text-[#f7f8f8] truncate">
              YouTuMax
            </span>
          )}
        </button>

        {onToggleCollapsed && isExpanded && (
          <button
            type="button"
            data-testid="floating-dock-collapse-btn"
            onClick={onToggleCollapsed}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.05] transition-colors cursor-pointer shrink-0"
          >
            <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Expand Toggle when Collapsed (lg+ only) */}
      {onToggleCollapsed && collapsed && (
        <div className="hidden lg:flex justify-center pb-2 shrink-0">
          <button
            type="button"
            data-testid="floating-dock-collapse-btn"
            onClick={onToggleCollapsed}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.05] transition-colors cursor-pointer"
          >
            <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Primary Action Button (NOT a nav tab) */}
      <div className="px-3 pb-3 shrink-0">
        <button
          type="button"
          data-testid="sidebar-new-reel-btn"
          onClick={onNewReel}
          aria-label="New Reel"
          title="New Reel"
          className={`w-full h-10 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-[13px] font-semibold inline-flex items-center transition-colors cursor-pointer active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 ${
            collapsed ? 'justify-center px-0' : 'justify-center lg:gap-2 lg:px-3'
          }`}
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          {isExpanded && <span className="hidden lg:inline whitespace-nowrap">New Reel</span>}
        </button>
      </div>

      {/* 3 Main Nav Destinations */}
      <nav
        aria-label="Primary workspace navigation"
        className="flex-1 min-h-0 overflow-y-auto px-3 space-y-1"
      >
        {MAIN_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeDestination === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`sidebar-nav-${item.id}`}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              title={collapsed ? item.label : undefined}
              onClick={() => onSelectDestination(item.id)}
              className={`w-full h-10 rounded-xl flex items-center border transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 ${
                collapsed
                  ? 'justify-center px-0'
                  : 'justify-center lg:justify-start lg:gap-2.5 lg:px-3'
              } ${
                isActive
                  ? 'bg-[#191a1f] border-white/[0.12] text-[#f7f8f8] font-semibold'
                  : 'border-transparent text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.04] font-medium'
              }`}
            >
              <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
              {isExpanded && (
                <span className="hidden lg:inline text-[13px] whitespace-nowrap truncate">
                  {item.label}
                </span>
              )}
            </button>
          );
        })}

        {/* Utility Trigger: Search / Actions (⌘K) */}
        <div className="pt-2">
          <button
            type="button"
            data-testid="sidebar-cmdk-btn"
            onClick={onOpenCommandPalette}
            aria-label="Search or jump to action (Cmd+K)"
            title="Search / Actions (⌘K)"
            className={`w-full h-9 rounded-xl flex items-center border border-white/[0.09] bg-[#111215] hover:border-white/[0.16] text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 ${
              collapsed
                ? 'justify-center px-0'
                : 'justify-center lg:justify-between lg:px-2.5'
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {isExpanded && (
                <span className="hidden lg:inline text-[12px] font-medium whitespace-nowrap truncate">
                  Search / Actions
                </span>
              )}
            </span>
            {isExpanded && (
              <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded bg-[#191a1f] border border-white/[0.09] font-mono text-[10px] text-[#8a8f98] shrink-0">
                ⌘K
              </kbd>
            )}
          </button>
        </div>
      </nav>

      {/* Pinned Sidebar Footer: Your Style · Active + Plan/Trial Badge + Settings / Sign Out */}
      <div className="mt-auto shrink-0 border-t border-white/[0.08] p-3 space-y-2">
        <button
          type="button"
          data-testid="sidebar-nav-style"
          aria-label="Your Style — Active"
          aria-current={isStyleActive ? 'page' : undefined}
          title={collapsed ? 'Your Style · Active' : undefined}
          onClick={() => onSelectDestination('style')}
          className={`w-full rounded-xl flex items-center border transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 ${
            collapsed
              ? 'justify-center h-10 px-0'
              : 'justify-center lg:justify-start lg:gap-2.5 p-2 lg:px-2.5'
          } ${
            isStyleActive
              ? 'bg-[#191a1f] border-white/[0.14] text-[#f7f8f8]'
              : 'bg-[#111215] border-white/[0.09] hover:border-white/[0.16] text-[#d0d6e0]'
          }`}
        >
          <span className="relative flex h-7 w-7 items-center justify-center rounded-full bg-[#191a1f] border border-white/[0.14] text-[11px] font-semibold text-[#f7f8f8] shrink-0">
            {userInitial}
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#22c55e] ring-2 ring-[#08090a]"
            />
          </span>
          {isExpanded && (
            <span className="hidden lg:flex flex-col items-start min-w-0 flex-1 text-left">
              <span className="text-[12.5px] font-semibold text-[#f7f8f8] truncate leading-tight">
                Your Style
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#22c55e] leading-tight mt-0.5">
                <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" aria-hidden="true" />
                <span>Active</span>
              </span>
            </span>
          )}
        </button>

        <button
          type="button"
          data-testid="sidebar-plan-badge"
          onClick={onOpenPlanBilling}
          title={planBadgeText}
          className={`w-full rounded-lg border text-[11px] font-mono tabular-nums transition-colors cursor-pointer ${
            collapsed
              ? 'hidden'
              : 'hidden lg:flex items-center justify-between gap-2 px-2.5 py-1.5'
          } ${
            wallet.isReverseTrial
              ? 'bg-[#7c3aed]/12 border-[#7c3aed]/35 text-[#e9d5ff] hover:border-[#7c3aed]/55'
              : wallet.isUnlimitedOwner
                ? 'bg-[#111215] border-[#22c55e]/35 text-[#d0d6e0] hover:border-[#22c55e]/60'
                : 'bg-[#111215] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.16]'
          }`}
        >
          <span className="truncate">{planBadgeText}</span>
        </button>

        <div
          className={`flex items-center gap-1 ${
            collapsed ? 'flex-col' : 'justify-center lg:justify-between'
          }`}
        >
          {onOpenSettings && (
            <button
              type="button"
              data-testid="sidebar-settings-btn"
              onClick={onOpenSettings}
              aria-label="Settings"
              title="Settings"
              className={`inline-flex items-center gap-1.5 h-8 rounded-lg text-[11.5px] font-medium text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.05] transition-colors cursor-pointer ${
                collapsed ? 'w-8 justify-center px-0' : 'w-8 justify-center lg:w-auto lg:px-2'
              }`}
            >
              <Settings className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {isExpanded && <span className="hidden lg:inline">Settings</span>}
            </button>
          )}
          {isGuestSession || !userEmail ? (
            onSignIn && (
              <button
                type="button"
                data-testid="sidebar-signin-btn"
                onClick={onSignIn}
                aria-label="Sign In"
                title="Sign In"
                className={`inline-flex items-center gap-1.5 h-8 rounded-lg text-[11.5px] font-medium text-[#d0d6e0] hover:text-[#f7f8f8] hover:bg-white/[0.05] transition-colors cursor-pointer ${
                  collapsed ? 'w-8 justify-center px-0' : 'w-8 justify-center lg:w-auto lg:px-2'
                }`}
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {isExpanded && <span className="hidden lg:inline">Sign In</span>}
              </button>
            )
          ) : (
            onSignOut && (
              <button
                type="button"
                data-testid="sidebar-signout-btn"
                onClick={onSignOut}
                aria-label="Sign Out"
                title="Sign Out"
                className={`inline-flex items-center gap-1.5 h-8 rounded-lg text-[11.5px] font-medium text-[#8a8f98] hover:text-[#fca5a5] hover:bg-white/[0.05] transition-colors cursor-pointer ${
                  collapsed ? 'w-8 justify-center px-0' : 'w-8 justify-center lg:w-auto lg:px-2'
                }`}
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {isExpanded && <span className="hidden lg:inline">Sign Out</span>}
              </button>
            )
          )}
        </div>
      </div>
    </aside>
  );
};
